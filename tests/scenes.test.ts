import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => '.', getLocale: () => 'en' },
  globalShortcut: { register: vi.fn(() => true), unregisterAll: vi.fn() }
}))
vi.mock('../src/main/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  redact: (s: string) => s
}))
// No Discord connection or Opus encoder in unit tests: the controller only needs a player it can pause.
vi.mock('@discordjs/voice', () => ({
  AudioPlayerStatus: { Idle: 'idle', Playing: 'playing', Paused: 'paused', AutoPaused: 'autopaused', Buffering: 'buffering' },
  NoSubscriberBehavior: { Pause: 'pause' },
  StreamType: { Opus: 'opus' },
  createAudioPlayer: () => ({ on: vi.fn(), play: vi.fn(), pause: vi.fn(), unpause: vi.fn(), stop: vi.fn(), state: { status: 'idle' } }),
  createAudioResource: () => ({})
}))
vi.mock('../src/main/audio/opus-stream', () => ({
  OpusMixerStream: class {
    destroyed = false
    destroy(): void {
      this.destroyed = true
    }
  }
}))

import { hotkeyBindings, type HotkeyActions } from '../src/main/hotkeys'
import { STARTER_SCENES } from '../src/main/library/scenes'
import { LibraryService } from '../src/main/library/service'
import type { AppPaths } from '../src/main/paths'
import { PlaybackController, queueFrom } from '../src/main/playback'
import { SettingsService } from '../src/main/settings'
import { HotkeysSchema, type Track } from '../src/shared/types'
import { ConstantSource } from './helpers'

const PACK = join(__dirname, '..', 'resources', 'default-library')
let work: string

function pathsFor(defaultLibrary: string): AppPaths {
  return {
    userData: work,
    settingsFile: join(work, 's.json'),
    tokenFile: join(work, 't.bin'),
    logsDir: work,
    libraryRoot: work,
    libraryFile: join(work, 'library.json'),
    filesDir: join(work, 'files'),
    defaultLibrary
  } as AppPaths
}

function track(id: string, kind: Track['kind'] = 'music'): Track {
  return { id, title: id, kind, source: 'user', file: `${id}.mp3`, durationMs: 60_000, gainDb: 0, volume: 1, tags: [], hidden: false, favorite: false, createdAt: 0 }
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'dnd-scenes-'))
})

afterEach(() => {
  rmSync(work, { recursive: true, force: true })
})

describe('starter scenes', () => {
  it('are added once from the default pack and stay deleted', () => {
    const first = new LibraryService(pathsFor(PACK))
    const scenes = first.view().scenes
    expect(scenes.map((s) => s.id)).toEqual(STARTER_SCENES.map((s) => s.id))
    // Every reference points at something the pack really has.
    const view = first.view()
    for (const scene of scenes) {
      if (scene.tabId) expect(view.tabs.some((t) => t.id === scene.tabId)).toBe(true)
      for (const id of scene.ambienceIds) expect(view.tracks.find((t) => t.id === id)?.kind).toBe('ambience')
    }
    expect(scenes.find((s) => s.id === 'builtin.scene.combat')).toMatchObject({ keepAmbience: true, musicMode: 'set', then: 'shuffle' })
    expect(scenes.find((s) => s.id === 'builtin.scene.storm')).toMatchObject({ musicMode: 'keep', ambienceIds: ['builtin.amb.rain', 'builtin.amb.wind'] })

    for (const scene of scenes) first.deleteScene(scene.id)
    first.flush()
    expect(new LibraryService(pathsFor(PACK)).view().scenes).toEqual([])
  })

  it('are not added without the default pack', () => {
    expect(new LibraryService(pathsFor(join(work, 'missing'))).view().scenes).toEqual([])
  })
})

describe('scene editing', () => {
  let library: LibraryService
  let battle: string

  beforeEach(() => {
    library = new LibraryService(pathsFor(join(work, 'missing')))
    for (const t of [track('m1'), track('m2'), track('a1', 'ambience'), track('a2', 'ambience'), track('a3', 'ambience'), track('a4', 'ambience')]) {
      library.addTrack(t)
    }
    battle = library.createTab('Battle', 'swords', '#fff').id
    library.addTracksToTab(battle, ['m1', 'm2'])
  })

  afterEach(() => library.flush())

  it('drops references the scene cannot use', () => {
    const gone = library.createScene('Lost', { tabId: 'nope', then: 'shuffle' })
    expect(gone).toMatchObject({ tabId: null, musicMode: 'keep' })

    const scene = library.createScene('Fight', { tabId: battle, queue: ['a1', 'm2', 'ghost'], ambienceIds: ['m1', 'a1', 'a1', 'a2', 'a3', 'a4'] })
    expect(scene.queue).toEqual(['m2'])
    // Any number of loops (2.3 dropped the cap of three); duplicates and non-loops are still dropped.
    expect(scene.ambienceIds).toEqual(['a1', 'a2', 'a3', 'a4'])
  })

  it('follows deleted tracks, tabs and effect pads', () => {
    const pad = library.createPad('m1', 'Boom', 'combat')
    library.addTrack(track('s1', 'sfx'))
    const scene = library.createScene('Fight', {
      tabId: battle,
      queue: ['m2', 'm1'],
      ambienceIds: ['a1', 'a2'],
      randomSfx: { padIds: [pad.id], minSec: 60, maxSec: 10 }
    })
    // The range is put the right way round.
    expect(scene.randomSfx).toMatchObject({ minSec: 10, maxSec: 60 })
    library.deleteTrack('a1')
    library.deleteTrack('m2')
    expect(library.getScene(scene.id)).toMatchObject({ ambienceIds: ['a2'], queue: ['m1'], musicMode: 'set' })
    library.deletePad(pad.id)
    expect(library.getScene(scene.id).randomSfx.padIds).toEqual([])
    library.deleteTab(battle)
    // The scene's own song still plays without its playlist.
    expect(library.getScene(scene.id)).toMatchObject({ tabId: null, musicMode: 'set', queue: ['m1'] })
    library.deleteTrack('m1')
    // With nothing left to play it switches ambience instead of cutting the music.
    expect(library.getScene(scene.id)).toMatchObject({ musicMode: 'keep', queue: [] })
  })

  it('gives each hotkey to one scene only', () => {
    const a = library.createScene('A', { hotkey: 'CommandOrControl+Alt+F1' })
    const b = library.createScene('B', {})
    library.updateScene(b.id, { hotkey: 'CommandOrControl+Alt+F1' })
    expect(library.getScene(a.id).hotkey).toBe('')
    expect(library.getScene(b.id).hotkey).toBe('CommandOrControl+Alt+F1')
  })

  it('reorders and keeps unknown ids out', () => {
    const a = library.createScene('A', {})
    const b = library.createScene('B', {})
    const c = library.createScene('C', {})
    library.reorderScenes([c.id, 'ghost', a.id])
    expect(library.view().scenes.map((s) => s.id)).toEqual([c.id, a.id, b.id])
  })
})

describe('playing a scene', () => {
  let library: LibraryService
  let settings: SettingsService
  let playback: PlaybackController
  let battle: string
  let town: string

  const musicLayers = (): number => playback.core.allLayers().filter((l) => l.bus === 'music' && !l.stopping).length

  beforeEach(() => {
    const paths = pathsFor(join(work, 'missing'))
    library = new LibraryService(paths)
    settings = new SettingsService(paths)
    for (const t of [track('m1'), track('m2'), track('m3'), track('a1', 'ambience'), track('a2', 'ambience'), track('a3', 'ambience')]) {
      library.addTrack(t)
    }
    battle = library.createTab('Battle', 'swords', '#fff').id
    library.addTracksToTab(battle, ['m1', 'm2'])
    town = library.createTab('Town', 'castle', '#fff').id
    library.addTracksToTab(town, ['m3'])
    playback = new PlaybackController(library, settings, () => new ConstantSource(0.1))
  })

  afterEach(() => {
    playback.dispose()
    library.flush()
    settings.flush()
  })

  it('crossfades to the playlist and sets exactly the scene ambience', () => {
    playback.toggleAmbience('a1')
    const scene = library.createScene('Fight', { tabId: battle, ambienceIds: ['a2', 'a3'] })
    playback.playScene(scene.id)
    const state = playback.snapshot()
    expect(state.activeTabId).toBe(battle)
    expect(['m1', 'm2']).toContain(state.music?.trackId)
    expect([...state.ambience].sort()).toEqual(['a2', 'a3'])
    expect(state.activeSceneId).toBe(scene.id)
  })

  it('keeps the surroundings when the scene says so', () => {
    playback.toggleAmbience('a1')
    playback.playScene(library.createScene('Initiative', { tabId: battle, keepAmbience: true }).id)
    expect(playback.snapshot().ambience).toEqual(['a1'])
  })

  it('does not jump to another song when the same scene is picked again', () => {
    const scene = library.createScene('Fight', { tabId: battle })
    playback.playScene(scene.id)
    const first = playback.snapshot().music?.trackId
    playback.playScene(scene.id)
    expect(playback.snapshot().music?.trackId).toBe(first)
    expect(musicLayers()).toBe(1)
  })

  it('seeks within the song, keeping the song and the pause', () => {
    const inputs: unknown[] = []
    playback.dispose()
    playback = new PlaybackController(library, settings, (input) => {
      inputs.push(input)
      return new ConstantSource(0.1)
    })
    playback.playScene(library.createScene('Duel', { queue: ['m1'], then: 'sequential', tabId: battle }).id)
    playback.pause()
    playback.seek(30_000)
    const state = playback.snapshot()
    expect(state.music).toMatchObject({ trackId: 'm1', positionMs: 30_000, durationMs: 60_000 })
    expect(state.paused).toBe(true)
    expect(inputs.at(-1)).toMatchObject({ startMs: 30_000 })
    expect(musicLayers()).toBe(1)
    expect(playback.core.allLayers().find((l) => l.bus === 'music' && !l.stopping)?.held).toBe(true)
  })

  it('never seeks into the last second, and ignores a seek with nothing playing', () => {
    playback.seek(5000)
    expect(playback.snapshot().music).toBeNull()
    playback.playScene(library.createScene('Duel', { queue: ['m1'], then: 'sequential', tabId: battle }).id)
    playback.seek(10_000_000)
    expect(playback.snapshot().music?.positionMs).toBe(59_000)
  })

  it('plays its own songs first, then the rest of the playlist', () => {
    playback.playScene(library.createScene('Duel', { queue: ['m3', 'm2'], then: 'sequential', tabId: battle }).id)
    const state = playback.snapshot()
    expect(state.music?.trackId).toBe('m3')
    expect(state.upNext).toEqual(['m2', 'm1'])
    expect(state.activeTabId).toBe(battle)
  })

  it('repeats its songs, or ends in silence', () => {
    playback.playScene(library.createScene('Loop', { queue: ['m1', 'm3'], then: 'repeat' }).id)
    // Up next never lists the song that is playing now.
    expect(playback.snapshot()).toMatchObject({ activeTabId: null, upNext: ['m3'] })
    playback.playScene(library.createScene('Once', { queue: ['m1', 'm3'], then: 'stop' }).id)
    expect(playback.snapshot().upNext).toEqual(['m3'])
    playback.next()
    expect(playback.snapshot().music?.trackId).toBe('m3')
    // Next at the end of a queue that does not loop ends the music.
    playback.next()
    expect(playback.snapshot().music).toBeNull()
  })

  it('pauses music and ambience with a fade, keeps effects playable, and resumes from the same spot', () => {
    library.addTrack(track('s1', 'sfx'))
    const pad = library.createPad('s1', 'Door', 'other')
    playback.playTab(town)
    playback.toggleAmbience('a1')
    for (let i = 0; i < 5; i++) playback.core.mixFrame()
    playback.pause()
    for (let i = 0; i < 400; i++) playback.core.mixFrame()
    const held = [...playback.core.allLayers()]
    expect(held.every((l) => l.frozen)).toBe(true)
    const position = held.map((l) => l.framesPlayed)
    expect(playback.core.audibleCount).toBe(0)

    playback.triggerSfx(pad.id)
    expect(playback.snapshot().paused).toBe(true)
    expect(playback.core.audibleCount).toBe(1)
    playback.core.mixFrame()
    expect(held.map((l) => l.framesPlayed)).toEqual(position)

    playback.resume()
    playback.core.mixFrame()
    expect(playback.snapshot()).toMatchObject({ paused: false, activeTabId: town, ambience: ['a1'] })
    expect(held.map((l) => l.framesPlayed)).toEqual(position.map((n) => n + 1))
  })

  it('ends a pause when something new is played', () => {
    playback.playTab(town)
    playback.pause()
    playback.toggleAmbience('a2')
    expect(playback.snapshot().paused).toBe(false)
  })

  it('can keep or stop the music and only change the weather', () => {
    playback.playTab(town)
    playback.playScene(library.createScene('Rain', { musicMode: 'keep', ambienceIds: ['a1'] }).id)
    expect(playback.snapshot()).toMatchObject({ activeTabId: town, ambience: ['a1'] })
    expect(playback.snapshot().music?.trackId).toBe('m3')

    playback.playScene(library.createScene('Silence', { then: 'stop', ambienceIds: ['a2'] }).id)
    expect(playback.snapshot()).toMatchObject({ activeTabId: null, music: null, ambience: ['a2'] })
  })

  it('plays its random effects now and then, and stops them when the scene changes', () => {
    vi.useFakeTimers()
    try {
      library.addTrack(track('s1', 'sfx'))
      const pad = library.createPad('s1', 'Thunder', 'nature')
      const storm = library.createScene('Storm', { musicMode: 'keep', randomSfx: { padIds: [pad.id], minSec: 10, maxSec: 10 } })
      playback.playScene(storm.id)
      expect(playback.snapshot().sfx).toEqual([])
      vi.advanceTimersByTime(10_000)
      expect(playback.snapshot().sfx).toEqual([pad.id])
      playback.playTab(town)
      const before = playback.core.allLayers().filter((l) => l.bus === 'sfx').length
      vi.advanceTimersByTime(30_000)
      expect(playback.core.allLayers().filter((l) => l.bus === 'sfx').length).toBe(before)
    } finally {
      vi.useRealTimers()
    }
  })

  it('sets the scene balance and resumes after a pause', () => {
    playback.pause()
    playback.playScene(library.createScene('Quiet', { tabId: town, volumes: { music: 0.3, ambience: 0.9 } }).id)
    expect(settings.get().volumes).toMatchObject({ music: 0.3, ambience: 0.9 })
    expect(playback.snapshot().paused).toBe(false)
  })

  it('forgets the active scene on stop, on a hand-picked tab and when the scene is deleted', () => {
    const scene = library.createScene('Fight', { tabId: battle })
    playback.playScene(scene.id)
    playback.stop()
    expect(playback.snapshot().activeSceneId).toBeNull()

    playback.playScene(scene.id)
    playback.playTab(town)
    expect(playback.snapshot().activeSceneId).toBeNull()

    playback.playScene(scene.id)
    library.deleteScene(scene.id)
    playback.reconcile()
    expect(playback.snapshot().activeSceneId).toBeNull()
  })

  it('rejects an unknown scene', () => {
    expect(() => playback.playScene('ghost')).toThrow()
  })
})

describe('queueFrom', () => {
  const ids = ['a', 'b', 'c', 'd']

  it('starts a playlist at the chosen track in every mode', () => {
    expect(queueFrom('sequential', ids, 'c')).toEqual(ids)
    expect(queueFrom('loop_one', ids, 'c')).toEqual(['c'])
    const shuffled = queueFrom('shuffle', ids, 'c')
    expect(shuffled[0]).toBe('c')
    expect([...shuffled].sort()).toEqual(ids)
  })

  it('lets the mode pick without a start track', () => {
    expect(queueFrom('sequential', ids, null)).toEqual(ids)
    expect(queueFrom('loop_one', ids, null)).toEqual(['a'])
    expect([...queueFrom('shuffle', ids, null)].sort()).toEqual(ids)
  })
})

describe('scene hotkeys', () => {
  const actions = (): HotkeyActions => ({ pause: vi.fn(), panic: vi.fn(), next: vi.fn(), stop: vi.fn(), sfx: vi.fn(), scene: vi.fn() })

  it('binds scene keys after the app actions and drops ones already taken', () => {
    const a = actions()
    const bindings = hotkeyBindings(HotkeysSchema.parse({}), a, [
      { id: 'tavern', hotkey: 'CommandOrControl+Alt+F1' },
      { id: 'clash', hotkey: 'CommandOrControl+Alt+P' },
      { id: 'none', hotkey: '' }
    ])
    const keys = bindings.map(([key]) => key)
    expect(keys).toContain('CommandOrControl+Alt+F1')
    expect(keys.filter((k) => k === 'CommandOrControl+Alt+P')).toHaveLength(1)
    bindings.find(([key]) => key === 'CommandOrControl+Alt+F1')![1]()
    expect(a.scene).toHaveBeenCalledWith('tavern')
    // Ctrl+Alt+P stays the panic button.
    bindings.find(([key]) => key === 'CommandOrControl+Alt+P')![1]()
    expect(a.panic).toHaveBeenCalled()
  })
})
