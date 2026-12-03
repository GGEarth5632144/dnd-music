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
import { MAX_LIST_AMBIENCE, type AppState, type Bus, type PlaybackMode, type RepeatMode, type Scene, type Track } from '@shared/types'
import { dbToGain, FRAME_MS } from './audio/constants'
import { FfmpegSource, type SourceInput } from './audio/ffmpeg-source'
import { Layer, MixCore, type FrameSource, type LayerBus, type LayerEndReason } from './audio/mix-core'
import { OpusMixerStream } from './audio/opus-stream'
import { AppError } from './errors'
import { sceneSetsMusic } from './library/scenes'
import type { LibraryService } from './library/service'
import { logger } from './logger'
import type { SettingsService } from './settings'

const START_FADE_MS = 400
/** A seek crossfades the song into itself this quickly: long enough to avoid a click, short enough to feel instant. */
const SEEK_FADE_MS = 60
/** A seek never lands closer than this to the end, so the song does not end the moment it is dragged there. */
const SEEK_END_GUARD_MS = 1000
const PANIC_FADE_MS = 1000
const MAX_MUSIC_LAYERS = 3
const POSITION_TICK_FRAMES = 25 // emit position updates every 500 ms
/** Resuming uses the stop fade but never takes longer than this, so Play always feels immediate. */
const RESUME_FADE_MAX_MS = 1500
const UP_NEXT_COUNT = 5
/** Pressing a lit pad stops it this quickly: no click, but it feels instant. */
const SFX_STOP_FADE_MS = 120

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
  /** Where in the song the layer started (after a seek); the layer itself counts from zero. */
  offsetMs: number
  loop: boolean
  advancing: boolean
}

/** A pad set to play more than once: how many plays are left, the play now sounding, and the wait before the next. */
interface SfxRepeat {
  trackId: string
  remaining: number
  layerId: string | null
  timer: NodeJS.Timeout | null
}

/**
 * Owns the mixer, the Discord audio player and all playback rules:
 * music queue with crossfades (plus songs added to the queue by hand and repeat-one), any number of ambience
 * loops, overlapping SFX that can repeat, pause and panic.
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
  /**
   * Whether the playlist or scene starts over after its last song: "repeat" follows the repeat button, "always"
   * is a scene set to repeat its songs or a tab in "loop one" mode, "never" a scene followed by silence.
   */
  private contextLoop: 'repeat' | 'always' | 'never' = 'repeat'
  private activeTabId: string | null = null
  private activeSceneId: string | null = null
  private readonly ambience = new Map<string, Layer>()
  private sfx: { layer: Layer; padId: string }[] = []
  private readonly sfxRepeats = new Map<string, SfxRepeat>()
  /** Songs added with "Add to queue"; they play before the playlist carries on, in the order they were added. */
  private userQueue: string[] = []
  /** The song playing now or last, for repeat-one (the slot is already gone when a song ends). */
  private lastTrackId: string | null = null
  /** Which track each live layer is decoding, so a track can be released before its file is deleted. */
  private readonly layerTracks = new Map<string, string>()
  private frameCounter = 0
  private randomTimer: NodeJS.Timeout | null = null
  private pauseCheckPending = false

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
        ? { trackId: this.music.trackId, positionMs: this.music.offsetMs + this.music.layer.positionMs, durationMs: this.music.durationMs }
        : null,
      upNext: this.upNext(),
      queued: [...this.userQueue],
      repeat: this.repeat,
      upcoming: this.queueIndex >= 0 ? this.queue.slice(this.queueIndex + 1) : [],
      contextLoops: this.loops && this.queue.length > 0,
      ambience: [...this.ambience.keys()],
      sfx: this.sfx.map((s) => s.padId),
      sfxRepeating: [...this.sfxRepeats.keys()],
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
    this.clearRandomSfx()
    this.unpause()
    this.contextLoop = 'repeat'
    if (tabId) {
      const tab = this.library.getTab(tabId)
      const ids = this.library.playableMusic(tabId).map((t) => t.id)
      this.mode = tab.mode
      if (tab.mode === 'loop_one') this.contextLoop = 'always'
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
    this.clearRandomSfx()
    this.unpause()
    this.endRepeatOne()
    this.startTabMusic(tab.id, null)
    this.setAmbience(tab.ambienceIds)
    this.activeSceneId = null
    this.changed()
  }

  /**
   * Switches the whole mood at once: the scene's songs crossfade in (then the rest of its playlist, a repeat or
   * silence), ambience loops that do not belong fade out and new ones fade in, the music/ambience levels glide to
   * the scene's balance, and its random effects start. Picking the scene that is already playing keeps the
   * current song instead of jumping to another one. A scene always means "play this now", even when paused.
   */
  playScene(sceneId: string): void {
    const scene = this.library.getScene(sceneId)
    const wasActive = this.activeSceneId === scene.id
    this.unpause()
    if (scene.volumes) {
      const volumes = { ...this.settings.get().volumes, ...scene.volumes }
      this.core.setVolume('music', volumes.music)
      this.core.setVolume('ambience', volumes.ambience)
      this.settings.update({ volumes })
    }
    if (sceneSetsMusic(scene)) {
      const samePlaylist = scene.queue.length === 0 && scene.tabId !== null && scene.tabId === this.activeTabId
      if (!(this.music && (wasActive || samePlaylist))) {
        this.endRepeatOne()
        this.startSceneMusic(scene)
      }
    }
    if (!scene.keepAmbience) {
      this.setAmbience(
        scene.ambienceIds.filter((id) => {
          const track = this.library.findTrack(id)
          return !!track && track.kind === 'ambience' && !track.hidden
        })
      )
    }
    this.activeSceneId = scene.id
    this.scheduleRandomSfx(scene.id)
    this.changed()
  }

  /** Skips to the next song (Next skips past a repeating song too); after the last song of the queue, the music stops. */
  next(): void {
    if (!this.music && this.queue.length === 0 && this.userQueue.length === 0) throw new AppError('playback.queueEmpty')
    this.unpause()
    if (!this.advance(this.crossfadeFor(this.activeTabId), true)) this.fadeOutMusic(this.crossfadeFor(this.activeTabId))
    this.changed()
  }

  stop(): void {
    this.fadeOutMusic(this.settings.get().playback.stopFadeMs)
    this.queue = []
    this.queueIndex = -1
    this.userQueue = []
    this.endRepeatOne()
    this.activeTabId = null
    this.activeSceneId = null
    this.clearRandomSfx()
    this.changed()
  }

  /**
   * Music and ambience fade out over the stop fade and freeze where they are; sound effects stay playable, so
   * the DM can still fire a door creak during a pause. Resume fades them back in from the same spot.
   */
  pause(): void {
    if (this.userPaused) return
    this.userPaused = true
    const fadeMs = this.settings.get().playback.stopFadeMs
    for (const layer of this.core.allLayers()) if (layer.bus !== 'sfx') layer.hold(fadeMs)
    this.changed()
  }

  resume(): void {
    this.unpause()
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
    this.userPaused = false
    this.syncPause()
    this.changed()
  }

  fadeAll(fadeMs: number): void {
    this.fadeOutLayers([...this.core.allLayers()], fadeMs)
    this.resetState()
  }

  toggleAmbience(trackId: string): void {
    const existing = this.ambience.get(trackId)
    if (existing) {
      this.fadeOutLayers([existing], this.ambienceFadeMs)
      this.ambience.delete(trackId)
    } else {
      this.unpause()
      this.startAmbience(trackId)
    }
    this.changed()
  }

  /**
   * Plays a pad, or stops it when it is lit (still sounding, or repeating), like an ambience switch. With the
   * "overlap" or "restart" press setting a sounding pad plays again instead, but a repeating pad always stops.
   */
  triggerSfx(padId: string): void {
    const pad = this.library.getPad(padId)
    const sounding = this.sfx.some((s) => s.padId === padId)
    if (this.sfxRepeats.has(padId) || (sounding && this.settings.get().playback.sfxPress === 'stop')) {
      this.stopSfx(padId)
      return
    }
    const track = this.library.getTrack(pad.trackId)
    const layer = this.startSfxLayer(track, pad.volume, padId)
    // repeat 0 = until stopped; 1 = once (no repeat state at all).
    if (pad.repeat !== 1) {
      const remaining = pad.repeat === 0 ? Number.POSITIVE_INFINITY : pad.repeat - 1
      this.sfxRepeats.set(padId, { trackId: track.id, remaining, layerId: layer.id, timer: null })
    }
    this.changed()
  }

  /** Stops a pad now: every copy still sounding, and any repeats still to come. */
  stopSfx(padId: string): void {
    this.cancelRepeat(padId)
    const stopping = this.sfx.filter((s) => s.padId === padId).map((s) => s.layer)
    this.sfx = this.sfx.filter((s) => s.padId !== padId)
    this.fadeOutLayers(stopping, SFX_STOP_FADE_MS)
    this.changed()
  }

  /** "Add to queue": the song plays after the current one, before the playlist carries on; right away if nothing plays. */
  addToQueue(trackId: string): void {
    const track = this.library.getTrack(trackId)
    if (track.kind !== 'music') return
    this.userQueue.push(track.id)
    if (!this.music) {
      this.unpause()
      this.advance(START_FADE_MS, true)
    }
    this.changed()
  }

  /** Takes one song the DM added out of the queue (`index` counts in the added songs only). */
  removeFromQueue(index: number): void {
    if (index < this.userQueue.length) this.userQueue.splice(index, 1)
    this.changed()
  }

  /** Takes out every song the DM added; the playlist or scene carries on as it would have. */
  clearQueue(): void {
    this.userQueue = []
    this.changed()
  }

  /** Moves one added song to another place among the added songs. */
  moveInQueue(from: number, to: number): void {
    if (from >= this.userQueue.length || to >= this.userQueue.length || from === to) return
    const [id] = this.userQueue.splice(from, 1)
    this.userQueue.splice(to, 0, id!)
    this.changed()
  }

  /** Moves one of the playlist's coming songs to another place (both count in `upcoming`). */
  moveUpcoming(from: number, to: number): void {
    if (this.queueIndex < 0 || from === to) return
    const base = this.queueIndex + 1
    const count = this.queue.length - base
    if (from >= count || to >= count) return
    const [id] = this.queue.splice(base + from, 1)
    this.queue.splice(base + to, 0, id!)
    this.changed()
  }

  /** Skips one of the playlist's coming songs (`index` counts in `upcoming`). */
  removeUpcoming(index: number): void {
    if (this.queueIndex < 0) return
    const at = this.queueIndex + 1 + index
    if (at < this.queue.length) this.queue.splice(at, 1)
    this.changed()
  }

  setRepeat(mode: RepeatMode): void {
    if (mode === this.repeat) return
    this.settings.update({ playback: { ...this.settings.get().playback, repeat: mode } })
    this.changed()
  }

  /** Plays a song and keeps playing it again and again (repeat one). */
  playOnRepeat(trackId: string, tabId: string | null): void {
    this.playTrack(trackId, tabId)
    this.setRepeat('one')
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
    for (const [padId, repeat] of this.sfxRepeats) if (repeat.trackId === trackId) this.cancelRepeat(padId)
    this.userQueue = this.userQueue.filter((id) => id !== trackId)
    const currentId = this.queue[this.queueIndex]
    this.queue = this.queue.filter((id) => id !== trackId)
    this.queueIndex = currentId && currentId !== trackId ? this.queue.indexOf(currentId) : this.queueIndex - 1
    this.core.removeWhere((layer) => layerIds.has(layer.id))
    for (const id of layerIds) this.layerTracks.delete(id)
    this.syncPause()
    this.changed()
  }

  /** Keeps playback consistent after library edits (deleted tabs, hidden tracks, edited scenes). */
  reconcile(): void {
    if (this.activeSceneId) {
      const scene = this.library.view().scenes.find((s) => s.id === this.activeSceneId)
      if (!scene) {
        this.activeSceneId = null
        this.clearRandomSfx()
        this.changed()
      } else if (scene.randomSfx.padIds.length === 0) {
        this.clearRandomSfx()
      } else if (!this.randomTimer) {
        this.scheduleRandomSfx(scene.id)
      }
    }
    if (this.activeTabId && !this.library.view().tabs.some((t) => t.id === this.activeTabId)) {
      // The playing tab was deleted: let the current track finish, then stop.
      this.activeTabId = null
      this.queue = this.music ? [this.music.trackId] : []
      this.queueIndex = this.queue.length > 0 ? 0 : -1
      this.mode = 'sequential'
      this.contextLoop = 'never'
      if (this.music) this.music.advancing = true
      this.changed()
    }
  }

  dispose(): void {
    this.clearRandomSfx()
    this.clearSfxRepeats()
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

  private get repeat(): RepeatMode {
    return this.settings.get().playback.repeat
  }

  /** Whether the playlist or scene starts over after its last song. */
  private get loops(): boolean {
    return this.contextLoop === 'always' || (this.contextLoop === 'repeat' && this.repeat === 'all')
  }

  /**
   * Starting another playlist or scene, or Stop, ends "repeat one" (back to off), so a song put on repeat does
   * not keep playing over the next scene. "Repeat all" stays on.
   */
  private endRepeatOne(): void {
    if (this.repeat === 'one') this.setRepeat('off')
  }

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
    this.clearRandomSfx()
    this.clearSfxRepeats()
    this.music = null
    this.queue = []
    this.queueIndex = -1
    this.userQueue = []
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
    this.contextLoop = tab.mode === 'loop_one' ? 'always' : 'repeat'
    this.activeTabId = tabId
    this.queue = queueFrom(tab.mode, ids, start)
    this.queueIndex = start ? this.queue.indexOf(start) : this.queue.length > 0 ? 0 : -1
    const first = this.queue[this.queueIndex]
    if (first) this.startMusic(this.library.getTrack(first), this.crossfadeFor(tabId))
    else this.fadeOutMusic(this.crossfadeFor(tabId))
  }

  /** Queues the scene's own songs, then (by `then`) the rest of its playlist, and crossfades into the first. */
  private startSceneMusic(scene: Scene): void {
    const tab = scene.tabId ? this.library.view().tabs.find((t) => t.id === scene.tabId) : undefined
    const playable = (id: string): boolean => {
      const track = this.library.findTrack(id)
      return !!track && track.kind === 'music' && !track.hidden
    }
    const songs = scene.queue.filter(playable)
    const usesPlaylist = (scene.then === 'shuffle' || scene.then === 'sequential') && !!tab
    const rest = usesPlaylist && tab ? this.library.playableMusic(tab.id).map((t) => t.id).filter((id) => !songs.includes(id)) : []
    this.queue = [...songs, ...(scene.then === 'shuffle' ? shuffle(rest) : rest)]
    this.mode = scene.then === 'shuffle' ? 'shuffle' : 'sequential'
    this.contextLoop = scene.then === 'repeat' ? 'always' : scene.then === 'stop' ? 'never' : 'repeat'
    this.activeTabId = usesPlaylist && tab ? tab.id : null
    this.queueIndex = this.queue.length > 0 ? 0 : -1
    const first = this.queue[0]
    if (first) this.startMusic(this.library.getTrack(first), this.crossfadeFor(this.activeTabId))
    else this.fadeOutMusic(this.settings.get().playback.stopFadeMs)
  }

  /** Any "play this" action ends a pause: held layers fade back in from where they stopped. */
  private unpause(): void {
    if (!this.userPaused) return
    this.userPaused = false
    const fadeMs = Math.min(this.settings.get().playback.stopFadeMs, RESUME_FADE_MAX_MS)
    for (const layer of this.core.allLayers()) layer.release(fadeMs)
    this.ensureStream()
    this.syncPause()
  }

  private upNext(): string[] {
    const out: string[] = [...this.userQueue]
    if (this.queueIndex < 0) return out
    for (let i = 1; i <= UP_NEXT_COUNT && i < this.queue.length; i++) {
      let index = this.queueIndex + i
      if (index >= this.queue.length) {
        // A shuffled queue is reshuffled when it wraps, so what comes after the end is not known yet.
        if (!this.loops || this.mode === 'shuffle') break
        index %= this.queue.length
      }
      out.push(this.queue[index]!)
    }
    return out
  }

  private cancelRepeat(padId: string): void {
    const repeat = this.sfxRepeats.get(padId)
    if (repeat?.timer) clearTimeout(repeat.timer)
    this.sfxRepeats.delete(padId)
  }

  private clearSfxRepeats(): void {
    for (const padId of [...this.sfxRepeats.keys()]) this.cancelRepeat(padId)
  }

  /** A repeating pad's play ended: wait the pad's gap, then play it again, until no plays are left. */
  private continueRepeat(padId: string, layerId: string): void {
    const repeat = this.sfxRepeats.get(padId)
    if (!repeat || repeat.layerId !== layerId) return
    if (repeat.remaining <= 0) {
      this.sfxRepeats.delete(padId)
      return
    }
    repeat.layerId = null
    const gapMs = (this.library.view().sfxPads.find((p) => p.id === padId)?.repeatGapSec ?? 0) * 1000
    repeat.timer = setTimeout(() => {
      repeat.timer = null
      if (this.sfxRepeats.get(padId) !== repeat) return
      const pad = this.library.view().sfxPads.find((p) => p.id === padId)
      const track = pad ? this.library.findTrack(pad.trackId) : undefined
      if (!pad || !track || track.hidden) {
        this.sfxRepeats.delete(padId)
        this.changed()
        return
      }
      try {
        repeat.layerId = this.startSfxLayer(track, pad.volume, padId).id
        repeat.remaining -= 1
      } catch (error) {
        logger.warn('Repeating effect failed', error)
        this.sfxRepeats.delete(padId)
      }
      this.changed()
    }, gapMs)
    repeat.timer.unref?.()
  }

  private clearRandomSfx(): void {
    if (this.randomTimer) clearTimeout(this.randomTimer)
    this.randomTimer = null
  }

  /** Plays one of the scene's random effects at a random moment within its range, again and again. */
  private scheduleRandomSfx(sceneId: string): void {
    this.clearRandomSfx()
    const scene = this.library.view().scenes.find((s) => s.id === sceneId)
    if (!scene || scene.randomSfx.padIds.length === 0) return
    const { minSec, maxSec } = scene.randomSfx
    const delayMs = (minSec + Math.random() * Math.max(0, maxSec - minSec)) * 1000
    this.randomTimer = setTimeout(() => {
      this.randomTimer = null
      if (this.activeSceneId !== sceneId) return
      if (!this.userPaused) this.playRandomSfx(sceneId)
      this.scheduleRandomSfx(sceneId)
    }, delayMs)
    this.randomTimer.unref?.()
  }

  private playRandomSfx(sceneId: string): void {
    const view = this.library.view()
    const scene = view.scenes.find((s) => s.id === sceneId)
    const pads = (scene?.randomSfx.padIds ?? [])
      .map((id) => view.sfxPads.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => !!p && !p.hidden)
    const pad = pads[Math.floor(Math.random() * pads.length)]
    const track = pad ? this.library.findTrack(pad.trackId) : undefined
    if (!pad || !track || track.hidden) return
    try {
      // A little variation in loudness keeps a repeated sound from feeling mechanical.
      this.startSfxLayer(track, pad.volume * (0.65 + Math.random() * 0.35), pad.id)
      this.changed()
    } catch (error) {
      logger.warn('Random effect failed', error)
    }
  }

  /**
   * Jumps within the current song. The song restarts from that point under a very short crossfade, and a
   * paused song stays paused at the new spot.
   */
  seek(positionMs: number): void {
    const music = this.music
    if (!music) return
    const track = this.library.findTrack(music.trackId)
    if (!track) return
    const latest = Math.max(0, music.durationMs - SEEK_END_GUARD_MS)
    const target = Math.round(Math.max(0, Math.min(positionMs, latest)))
    this.startMusic(track, SEEK_FADE_MS, target)
    if (this.userPaused) this.music?.layer.hold(0)
  }

  private startMusic(track: Track, crossfadeMs: number, startMs = 0): void {
    // Music never uses ffmpeg's hard loop: "loop one" re-queues the same track and crossfades into it,
    // so a piece with a real ending still loops without a gap or a jump.
    const loop = false
    const hadMusic = this.music !== null
    this.fadeOutMusic(crossfadeMs)
    const layer = this.addLayer(
      'music',
      { file: this.library.trackPath(track), startMs },
      loop,
      dbToGain(track.gainDb) * track.volume,
      hadMusic ? crossfadeMs : START_FADE_MS,
      track.id
    )
    this.music = { layer, trackId: track.id, durationMs: track.durationMs, offsetMs: startMs, loop, advancing: false }
    this.lastTrackId = track.id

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
      this.fadeOutLayers([this.music.layer], fadeMs)
      this.music = null
    }
  }

  /**
   * Fades layers out. While nothing pulls sound from the mixer (the bot is not in a channel yet, or the player
   * is paused) a fade never advances, so the layers are removed now; otherwise they would sit there and fade
   * out audibly the moment the bot joins.
   */
  private fadeOutLayers(layers: Layer[], fadeMs: number): void {
    if (layers.length === 0) return
    if (this.player.state.status === AudioPlayerStatus.Playing) {
      for (const layer of layers) layer.stop(fadeMs)
      return
    }
    const gone = new Set(layers)
    this.core.removeWhere((layer) => gone.has(layer))
    for (const layer of layers) this.layerTracks.delete(layer.id)
    this.syncPause()
  }

  /**
   * Moves to the next song: the same one again under repeat-one (unless the DM pressed Next), else the songs
   * added to the queue, else the playlist.
   */
  /**
   * Starts whatever comes next: the same song under repeat one (not for Next), then the songs the DM added, then
   * the playlist or scene. Returns false when nothing is left: the queue has ended and the music stops.
   */
  private advance(crossfadeMs: number, manual = false): boolean {
    if (this.repeat === 'one' && !manual && this.lastTrackId) {
      const again = this.library.findTrack(this.lastTrackId)
      if (again && again.kind === 'music' && !again.hidden) {
        this.startMusic(again, crossfadeMs)
        return true
      }
    }
    while (this.userQueue.length > 0) {
      const queued = this.library.findTrack(this.userQueue.shift()!)
      if (queued && queued.kind === 'music' && !queued.hidden) {
        this.startMusic(queued, crossfadeMs)
        return true
      }
    }
    if (this.queue.length === 0) return false
    let nextIndex = this.queueIndex + 1
    if (nextIndex >= this.queue.length) {
      if (!this.loops) {
        // The end of the queue: the last song finishes on its own and then it is quiet (no songs picked for the DM).
        this.queue = []
        this.queueIndex = -1
        return false
      }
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
      return this.queue.length > 0 ? this.advance(crossfadeMs, manual) : false
    }
    this.startMusic(track, crossfadeMs)
    return true
  }

  private startAmbience(trackId: string): void {
    const track = this.library.getTrack(trackId)
    // No limit the DM would ever meet; only a guard against starting hundreds of decoders by accident.
    if (this.ambience.size >= MAX_LIST_AMBIENCE) {
      const [oldestId, oldest] = this.ambience.entries().next().value as [string, Layer]
      this.fadeOutLayers([oldest], this.ambienceFadeMs)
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
        this.fadeOutLayers([layer], this.ambienceFadeMs)
        this.ambience.delete(id)
      }
    }
    for (const id of ids) {
      if (!this.ambience.has(id) && this.library.findTrack(id)) this.startAmbience(id)
    }
  }

  private startSfxLayer(track: Track, padVolume: number, padId: string): Layer {
    const { sfxPolyphony, sfxPress } = this.settings.get().playback
    if (sfxPress === 'restart') {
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
    return layer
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
    const effect = this.sfx.find((s) => s.layer === layer)
    this.sfx = this.sfx.filter((s) => s.layer !== layer)
    if (effect) this.continueRepeat(effect.padId, layer.id)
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
      const remaining = music.durationMs - (music.offsetMs + music.layer.positionMs)
      const hasNext =
        this.userQueue.length > 0 || this.repeat === 'one' || this.queueIndex + 1 < this.queue.length || (this.loops && this.queue.length > 0)
      if (remaining <= crossfade + FRAME_MS * 2 && hasNext) {
        music.advancing = true
        // Start the next track now so it overlaps the tail of the current one,
        // unless the user picked another track in the meantime.
        setImmediate(() => {
          if (this.music === music) this.advance(Math.max(START_FADE_MS, Math.min(crossfade, remaining)))
        })
      }
    }
    if (++this.frameCounter % POSITION_TICK_FRAMES === 0 && this.music) this.emit('changed')
    // Once a pause has faded everything out, stop streaming silence to Discord (deferred out of the mix call).
    if (this.userPaused && !this.pauseCheckPending && this.core.audibleCount === 0) {
      this.pauseCheckPending = true
      setImmediate(() => {
        this.pauseCheckPending = false
        this.syncPause()
      })
    }
  }

  private ensureStream(): void {
    if (this.stream && !this.stream.destroyed) return
    this.stream = new OpusMixerStream(this.core)
    this.player.play(createAudioResource(this.stream, { inputType: StreamType.Opus }))
  }

  /** Pauses the Discord player when nothing is audible (idle, or paused with no effect playing). */
  private syncPause(): void {
    const shouldPause = this.core.audibleCount === 0
    const status = this.player.state.status
    if (shouldPause && status === AudioPlayerStatus.Playing) this.player.pause(true)
    else if (!shouldPause && status === AudioPlayerStatus.Paused) this.player.unpause()
  }

  private changed(): void {
    this.emit('changed')
  }
}
