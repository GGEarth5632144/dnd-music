import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  createAudioPlayer,
  createAudioResource,
  type AudioPlayer,
  type VoiceConnection
} from '@discordjs/voice'
import { MAX_AMBIENCE_LAYERS, type AppState, type Bus, type PlaybackMode, type Track } from '@shared/types'
import { dbToGain, FRAME_MS } from './audio/constants'
import { FfmpegSource, type SourceInput } from './audio/ffmpeg-source'
import { Layer, MixCore, type FrameSource, type LayerBus, type LayerEndReason } from './audio/mix-core'
import { OpusMixerStream } from './audio/opus-stream'
import { AppError } from './errors'
import type { LibraryService } from './library/service'
import { logger } from './logger'
import type { SettingsService } from './settings'

const START_FADE_MS = 400
const PANIC_FADE_MS = 1000
const MAX_MUSIC_LAYERS = 3
const POSITION_TICK_FRAMES = 25 // emit position updates every 500 ms

/** Chime used by the setup wizard's "test sound" button. */
const TEST_TONE =
  "aevalsrc='0.5*sin(2*PI*880*t)*exp(-4*t)+0.35*sin(2*PI*1320*(t-0.18))*exp(-4*(t-0.18))*gte(t,0.18)':s=48000:d=1.6"

export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/**
 * Play order for a tab. With a start track: shuffle plays it first then the rest at random, "in order" keeps the
 * tab order (starting at that track), loop-one repeats just it. Without one, the mode picks the first track.
 */
export function queueFrom(mode: PlaybackMode, ids: string[], start: string | null): string[] {
  if (start) {
    if (mode === 'shuffle') return [start, ...shuffle(ids.filter((id) => id !== start))]
    if (mode === 'sequential') return ids.includes(start) ? ids : [start, ...ids]
    return [start]
  }
  if (mode === 'shuffle') return shuffle(ids)
  return mode === 'loop_one' ? ids.slice(0, 1) : ids
}

export type SourceFactory = (input: SourceInput, loop: boolean) => FrameSource

interface MusicSlot {
  layer: Layer
  trackId: string
  durationMs: number
  loop: boolean
  advancing: boolean
}

/**
 * Owns the mixer, the Discord audio player and all playback rules:
 * music queue with crossfades, up to three ambience loops, up to four overlapping SFX, pause and panic.
 */
export class PlaybackController extends EventEmitter<{ changed: [] }> {
  readonly core: MixCore
  readonly player: AudioPlayer
  private stream: OpusMixerStream | null = null
  private userPaused = false
  private music: MusicSlot | null = null
  private queue: string[] = []
  private queueIndex = -1
  private mode: PlaybackMode = 'shuffle'
  private activeTabId: string | null = null
  private activeSceneId: string | null = null
  private readonly ambience = new Map<string, Layer>()
  private sfx: { layer: Layer; padId: string }[] = []
  /** Which track each live layer is decoding, so a track can be released before its file is deleted. */
  private readonly layerTracks = new Map<string, string>()
  private frameCounter = 0

  constructor(
    private readonly library: LibraryService,
    private readonly settings: SettingsService,
    private readonly createSource: SourceFactory = (input, loop) => new FfmpegSource(input, loop)
  ) {
    super()
    this.core = new MixCore(settings.get().volumes, {
      onLayerEnded: (layer, reason) => this.onLayerEnded(layer, reason),
      onFrame: () => this.onFrame()
    })
    this.core.setDuck(settings.get().playback.duckDb)
    this.player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause, maxMissedFrames: 250 } })
    this.player.on('stateChange', (oldState, newState) => {
      if (newState.status === AudioPlayerStatus.Playing && oldState.status !== AudioPlayerStatus.Playing) this.syncPause()
      if (newState.status === AudioPlayerStatus.Idle && this.core.layerCount > 0) {
        logger.warn('Audio player went idle while layers exist; restarting the mixer stream')
        this.stream = null
        this.ensureStream()
      }
    })
    this.player.on('error', (error) => {
      logger.error('Audio player error', error)
      this.stream = null
      this.ensureStream()
    })
  }

  attach(connection: VoiceConnection): void {
    connection.subscribe(this.player)
    this.ensureStream()
    this.syncPause()
  }

  snapshot(): AppState['playback'] {
    return {
      paused: this.userPaused,
      activeTabId: this.activeTabId,
      activeSceneId: this.activeSceneId,
      music: this.music
        ? { trackId: this.music.trackId, positionMs: this.music.layer.positionMs, durationMs: this.music.durationMs }
        : null,
      ambience: [...this.ambience.keys()],
      sfx: this.sfx.map((s) => s.padId),
      volumes: this.settings.get().volumes
    }
  }

  // ---------- public commands ----------

  playTrack(trackId: string, tabId: string | null): void {
    const track = this.library.getTrack(trackId)
    if (track.kind === 'ambience') return this.toggleAmbience(trackId)
    if (track.kind === 'sfx') {
      this.startSfxLayer(track, 1, trackId)
      return this.changed()
    }
    this.activeSceneId = null
    if (tabId) {
      const tab = this.library.getTab(tabId)
      const ids = this.library.playableMusic(tabId).map((t) => t.id)
      this.mode = tab.mode
      this.activeTabId = tabId
      this.queue = queueFrom(tab.mode, ids, trackId)
      this.queueIndex = this.queue.indexOf(trackId)
    } else {
      this.mode = 'sequential'
      this.activeTabId = null
      this.queue = [trackId]
      this.queueIndex = 0
    }
    this.startMusic(track, this.crossfadeFor(tabId))
  }

  playTab(tabId: string): void {
    const tab = this.library.getTab(tabId)
    this.startTabMusic(tab.id, null)
    this.setAmbience(tab.ambienceIds)
    this.activeSceneId = null
    this.changed()
  }

  /**
   * Switches the whole mood at once: the playlist crossfades in, ambience loops that do not belong fade out
   * and new ones fade in, and the music/ambience levels glide to the scene's balance. Picking the scene that is
   * already playing keeps the current song instead of jumping to another one.
   */
  playScene(sceneId: string): void {
    const scene = this.library.getScene(sceneId)
    if (scene.volumes) {
      const volumes = { ...this.settings.get().volumes, ...scene.volumes }
      this.core.setVolume('music', volumes.music)
      this.core.setVolume('ambience', volumes.ambience)
      this.settings.update({ volumes })
    }
    const tab = scene.music === 'tab' && scene.tabId ? this.library.view().tabs.find((t) => t.id === scene.tabId) : undefined
    if (tab) {
      const alreadyPlaying =
        this.activeTabId === tab.id && this.music !== null && (!scene.startTrackId || this.music.trackId === scene.startTrackId)
      if (!alreadyPlaying) this.startTabMusic(tab.id, scene.startTrackId)
    } else if (scene.music === 'stop') {
      this.fadeOutMusic(this.settings.get().playback.stopFadeMs)
      this.queue = []
      this.queueIndex = -1
      this.activeTabId = null
    }
    if (!scene.keepAmbience) {
      this.setAmbience(
        scene.ambienceIds.filter((id) => {
          const track = this.library.findTrack(id)
          return !!track && track.kind === 'ambience' && !track.hidden
        })
      )
    }
    // Choosing a scene means "play this now", even if the DM had paused.
    this.userPaused = false
    this.syncPause()
    this.activeSceneId = scene.id
    this.changed()
  }

  next(): void {
    if (this.queue.length === 0) throw new AppError('playback.queueEmpty')
    this.advance(this.crossfadeFor(this.activeTabId))
  }

  stop(): void {
    this.fadeOutMusic(this.settings.get().playback.stopFadeMs)
    this.queue = []
    this.queueIndex = -1
    this.activeTabId = null
    this.activeSceneId = null
    this.changed()
  }

  pause(): void {
    this.userPaused = true
    this.syncPause()
    this.changed()
  }

  resume(): void {
    this.userPaused = false
    this.ensureStream()
    this.syncPause()
    this.changed()
  }

  /** Fades every layer out within one second and clears all queues. */
  panic(): void {
    this.fadeAll(PANIC_FADE_MS)
    this.userPaused = false
    this.syncPause()
    this.changed()
  }

  /** Immediately silences everything (used when leaving the voice channel or being kicked). */
  stopAllNow(): void {
    this.core.removeWhere(() => true)
    this.layerTracks.clear()
    this.resetState()
    this.syncPause()
    this.changed()
  }

  fadeAll(fadeMs: number): void {
    for (const layer of this.core.allLayers()) layer.stop(fadeMs)
    this.resetState()
  }

  toggleAmbience(trackId: string): void {
    const existing = this.ambience.get(trackId)
    if (existing) {
      existing.stop(this.ambienceFadeMs)
      this.ambience.delete(trackId)
    } else {
      this.startAmbience(trackId)
    }
    this.changed()
  }

  triggerSfx(padId: string): void {
    const pad = this.library.getPad(padId)
    const track = this.library.getTrack(pad.trackId)
    this.startSfxLayer(track, pad.volume, padId)
    this.changed()
  }

  playTestTone(): void {
    this.addLayer('sfx', { lavfi: TEST_TONE }, false, 1, 0)
  }

  setVolume(bus: Bus, value: number): void {
    this.core.setVolume(bus, value)
    this.settings.update({ volumes: { ...this.settings.get().volumes, [bus]: value } })
    this.changed()
  }

  /** Stops anything that uses this track right away, so its file can be deleted (Windows locks open files). */
  releaseTrack(trackId: string): void {
    const layerIds = new Set([...this.layerTracks].filter(([, t]) => t === trackId).map(([layerId]) => layerId))
    if (this.music && layerIds.has(this.music.layer.id)) this.music = null
    this.ambience.delete(trackId)
    this.sfx = this.sfx.filter((s) => !layerIds.has(s.layer.id))
    const currentId = this.queue[this.queueIndex]
    this.queue = this.queue.filter((id) => id !== trackId)
    this.queueIndex = currentId && currentId !== trackId ? this.queue.indexOf(currentId) : this.queueIndex - 1
    this.core.removeWhere((layer) => layerIds.has(layer.id))
    for (const id of layerIds) this.layerTracks.delete(id)
    this.syncPause()
    this.changed()
  }

  /** Keeps playback consistent after library edits (deleted tabs, hidden tracks). */
  reconcile(): void {
    if (this.activeSceneId && !this.library.view().scenes.some((s) => s.id === this.activeSceneId)) {
      this.activeSceneId = null
      this.changed()
    }
    if (this.activeTabId && !this.library.view().tabs.some((t) => t.id === this.activeTabId)) {
      // The playing tab was deleted: let the current track finish, then stop.
      this.activeTabId = null
      this.queue = this.music ? [this.music.trackId] : []
      this.queueIndex = this.queue.length > 0 ? 0 : -1
      this.mode = 'sequential'
      if (this.music) this.music.advancing = true
      this.changed()
    }
  }

  dispose(): void {
    this.core.removeWhere(() => true)
    this.player.stop(true)
    this.stream?.destroy()
    this.stream = null
  }

  /** Re-reads playback settings that the mixer holds itself (currently: ducking). */
  applySettings(): void {
    this.core.setDuck(this.settings.get().playback.duckDb)
  }

  // ---------- internals ----------

  private get ambienceFadeMs(): number {
    return this.settings.get().playback.ambienceFadeMs
  }

  private crossfadeFor(tabId: string | null): number {
    const global = this.settings.get().crossfadeMs
    if (!tabId) return global
    const tab = this.library.view().tabs.find((t) => t.id === tabId)
    return tab?.crossfadeMs ?? global
  }

  private resetState(): void {
    this.music = null
    this.queue = []
    this.queueIndex = -1
    this.activeTabId = null
    this.activeSceneId = null
    this.ambience.clear()
    this.sfx = []
  }

  /** Queues a tab's music by its mode and crossfades into the first track (or out of the music if it has none). */
  private startTabMusic(tabId: string, startTrackId: string | null): void {
    const tab = this.library.getTab(tabId)
    const ids = this.library.playableMusic(tabId).map((t) => t.id)
    const start = startTrackId && ids.includes(startTrackId) ? startTrackId : null
    this.mode = tab.mode
    this.activeTabId = tabId
    this.queue = queueFrom(tab.mode, ids, start)
    this.queueIndex = start ? this.queue.indexOf(start) : this.queue.length > 0 ? 0 : -1
    const first = this.queue[this.queueIndex]
    if (first) this.startMusic(this.library.getTrack(first), this.crossfadeFor(tabId))
    else this.fadeOutMusic(this.crossfadeFor(tabId))
  }

  private startMusic(track: Track, crossfadeMs: number): void {
    // Music never uses ffmpeg's hard loop: "loop one" re-queues the same track and crossfades into it,
    // so a piece with a real ending still loops without a gap or a jump.
    const loop = false
    const hadMusic = this.music !== null
    this.fadeOutMusic(crossfadeMs)
    const layer = this.addLayer(
      'music',
      { file: this.library.trackPath(track) },
      loop,
      dbToGain(track.gainDb) * track.volume,
      hadMusic ? crossfadeMs : START_FADE_MS,
      track.id
    )
    this.music = { layer, trackId: track.id, durationMs: track.durationMs, loop, advancing: false }

    // Rapid tab switching can stack fading layers; keep at most three music layers alive.
    const musicLayers = this.core.allLayers().filter((l) => l.bus === 'music')
    if (musicLayers.length > MAX_MUSIC_LAYERS) {
      const excess = new Set(musicLayers.slice(0, musicLayers.length - MAX_MUSIC_LAYERS).map((l) => l.id))
      this.core.removeWhere((l) => excess.has(l.id))
    }
    this.changed()
  }

  private fadeOutMusic(fadeMs: number): void {
    if (this.music) {
      this.music.layer.stop(fadeMs)
      this.music = null
    }
  }

  private advance(crossfadeMs: number): void {
    if (this.queue.length === 0) return
    let nextIndex = this.queueIndex + 1
    if (nextIndex >= this.queue.length) {
      nextIndex = 0
      if (this.mode === 'shuffle' && this.queue.length > 2) {
        const last = this.queue[this.queue.length - 1]
        do this.queue = shuffle(this.queue)
        while (this.queue[0] === last)
      }
    }
    this.queueIndex = nextIndex
    const nextId = this.queue[nextIndex]!
    const track = this.library.findTrack(nextId)
    if (!track || track.hidden) {
      this.queue.splice(nextIndex, 1)
      this.queueIndex = nextIndex - 1
      if (this.queue.length > 0) this.advance(crossfadeMs)
      return
    }
    this.startMusic(track, crossfadeMs)
  }

  private startAmbience(trackId: string): void {
    const track = this.library.getTrack(trackId)
    if (this.ambience.size >= MAX_AMBIENCE_LAYERS) {
      const [oldestId, oldest] = this.ambience.entries().next().value as [string, Layer]
      oldest.stop(this.ambienceFadeMs)
      this.ambience.delete(oldestId)
    }
    const layer = this.addLayer(
      'ambience',
      { file: this.library.trackPath(track) },
      true,
      dbToGain(track.gainDb) * track.volume,
      this.ambienceFadeMs,
      track.id
    )
    this.ambience.set(trackId, layer)
  }

  private setAmbience(ids: string[]): void {
    const wanted = new Set(ids)
    for (const [id, layer] of this.ambience) {
      if (!wanted.has(id)) {
        layer.stop(this.ambienceFadeMs)
        this.ambience.delete(id)
      }
    }
    for (const id of ids) {
      if (!this.ambience.has(id) && this.library.findTrack(id)) this.startAmbience(id)
    }
  }

  private startSfxLayer(track: Track, padVolume: number, padId: string): void {
    const { sfxPolyphony, sfxRetrigger } = this.settings.get().playback
    if (sfxRetrigger === 'restart') {
      for (const s of this.sfx.filter((x) => x.padId === padId)) s.layer.stop(30)
      this.sfx = this.sfx.filter((x) => x.padId !== padId)
    }
    while (this.sfx.length >= sfxPolyphony) {
      const oldest = this.sfx.shift()
      oldest?.layer.stop(30)
    }
    const layer = this.addLayer(
      'sfx',
      { file: this.library.trackPath(track) },
      false,
      dbToGain(track.gainDb) * track.volume * padVolume,
      0,
      track.id
    )
    this.sfx.push({ layer, padId })
  }

  private addLayer(
    bus: LayerBus,
    input: SourceInput,
    loop: boolean,
    gain: number,
    fadeInMs: number,
    trackId?: string
  ): Layer {
    const layer = new Layer(randomUUID(), bus, this.createSource(input, loop), gain, fadeInMs)
    if (trackId) this.layerTracks.set(layer.id, trackId)
    this.core.add(layer)
    this.ensureStream()
    this.syncPause()
    return layer
  }

  private onLayerEnded(layer: Layer, reason: LayerEndReason): void {
    this.layerTracks.delete(layer.id)
    if (this.music?.layer === layer) {
      const wasAdvancing = this.music.advancing
      this.music = null
      if (reason === 'finished' && !wasAdvancing) this.advance(START_FADE_MS)
    }
    for (const [id, amb] of this.ambience) if (amb === layer) this.ambience.delete(id)
    this.sfx = this.sfx.filter((s) => s.layer !== layer)
    // Defer so the mixer finishes the current frame before the player is paused.
    setImmediate(() => {
      this.syncPause()
      this.changed()
    })
  }

  private onFrame(): void {
    const music = this.music
    if (music && !music.loop && !music.advancing && music.durationMs > 0) {
      const crossfade = this.crossfadeFor(this.activeTabId)
      const remaining = music.durationMs - music.layer.positionMs
      if (remaining <= crossfade + FRAME_MS * 2 && this.queue.length > 0) {
        music.advancing = true
        // Start the next track now so it overlaps the tail of the current one,
        // unless the user picked another track in the meantime.
        setImmediate(() => {
          if (this.music === music) this.advance(Math.max(START_FADE_MS, Math.min(crossfade, remaining)))
        })
      }
    }
    if (++this.frameCounter % POSITION_TICK_FRAMES === 0 && this.music) this.emit('changed')
  }

  private ensureStream(): void {
    if (this.stream && !this.stream.destroyed) return
    this.stream = new OpusMixerStream(this.core)
    this.player.play(createAudioResource(this.stream, { inputType: StreamType.Opus }))
  }

  /** Pauses the Discord player when the user paused or nothing is audible, so the bot does not stream silence. */
  private syncPause(): void {
    const shouldPause = this.userPaused || this.core.layerCount === 0
    const status = this.player.state.status
    if (shouldPause && status === AudioPlayerStatus.Playing) this.player.pause(true)
    else if (!shouldPause && status === AudioPlayerStatus.Paused) this.player.unpause()
  }

  private changed(): void {
    this.emit('changed')
  }
}
