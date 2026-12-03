import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

import type { SourceInput } from '../src/main/audio/ffmpeg-source'
import { AppError } from '../src/main/errors'
import { LibraryService } from '../src/main/library/service'
import type { AppPaths } from '../src/main/paths'
import { PlaybackController } from '../src/main/playback'
import { SettingsService } from '../src/main/settings'
import { SettingsSchema, type Track } from '../src/shared/types'
import { ConstantSource } from './helpers'

let work: string

function paths(): AppPaths {
  return {
    userData: work,
    settingsFile: join(work, 's.json'),
    tokenFile: join(work, 't.bin'),
    logsDir: work,
    libraryRoot: work,
    libraryFile: join(work, 'library.json'),
    filesDir: join(work, 'files'),
    defaultLibrary: join(work, 'no-pack')
  } as AppPaths
}

function track(id: string, kind: Track['kind'] = 'music'): Track {
  return { id, title: id, kind, source: 'user', file: `${id}.mp3`, durationMs: 60_000, gainDb: 0, volume: 1, tags: [], hidden: false, favorite: false, createdAt: 0 }
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'dnd-boards-'))
})

afterEach(() => {
  rmSync(work, { recursive: true, force: true })
})

describe('SFX and ambience groups', () => {
  it('turns the old SFX categories and the playlists holding loops into groups, once', () => {
    const before = new LibraryService(paths())
    for (const t of [track('m1'), track('a1', 'ambience'), track('a2', 'ambience'), track('s1', 'sfx'), track('s2', 'sfx'), track('s3', 'sfx')]) {
      before.addTrack(t)
    }
    before.createPad('s1', 'Sword', 'combat')
    before.createPad('s2', 'Spell', 'magic')
    before.createPad('s3', 'Misc', 'other')
    const forest = before.createTab('Forest', 'tree', '#fff')
    before.addTracksToTab(forest.id, ['m1', 'a1'])
    before.updateTab(forest.id, { ambienceIds: ['a2'] })
    before.createTab('Empty', 'castle', '#fff')
    before.flush()

    // library.json as 2.2 wrote it: no groups yet.
    const raw = JSON.parse(readFileSync(paths().libraryFile, 'utf8')) as Record<string, unknown>
    delete raw.groups
    delete raw.groupsSeeded
    writeFileSync(paths().libraryFile, JSON.stringify(raw))

    const opened = new LibraryService(paths())
    const groups = opened.view().groups
    expect(groups.map((g) => [g.kind, g.name])).toEqual([
      ['sfx', 'Combat'],
      ['sfx', 'Magic'],
      ['sfx', 'Other'],
      ['ambience', 'Forest']
    ])
    expect(groups.find((g) => g.name === 'Forest')?.itemIds).toEqual(['a1', 'a2'])

    // A group the DM deleted does not come back the next time the library opens.
    opened.deleteGroup(groups[0]!.id)
    opened.flush()
    expect(new LibraryService(paths()).view().groups.map((g) => g.name)).toEqual(['Magic', 'Other', 'Forest'])
  })

  it('puts a new pad in the group of its category, without making an "Other" group', () => {
    const library = new LibraryService(paths())
    library.addTrack(track('s1', 'sfx'))
    library.addTrack(track('s2', 'sfx'))
    const bolt = library.createPad('s1', 'Bolt', 'magic')
    library.createPad('s2', 'Thing', 'other')
    expect(library.view().groups).toEqual([{ id: 'group.sfx.magic', kind: 'sfx', name: 'Magic', itemIds: [bolt.id] }])
    library.flush()
  })

  it('makes, renames, reorders, fills and deletes groups, keeping out sounds of the other kind', () => {
    const library = new LibraryService(paths())
    for (const t of [track('m1'), track('a1', 'ambience'), track('a2', 'ambience'), track('s1', 'sfx')]) library.addTrack(t)
    const pad = library.createPad('s1', 'Door', 'other')

    const fight = library.createGroup('sfx', 'Fight', [pad.id, 'ghost', 'a1', pad.id])
    expect(fight.itemIds).toEqual([pad.id])
    const rain = library.createGroup('ambience', 'Rain', ['a1', 'm1', 's1'])
    expect(rain.itemIds).toEqual(['a1'])
    const camp = library.createGroup('ambience', 'Camp')

    library.setGroupItems(rain.id, ['a2', 'm1'], ['a1'])
    library.renameGroup(camp.id, 'Night camp')
    library.reorderGroups('ambience', [camp.id, rain.id])
    const view = library.view().groups
    expect(view.map((g) => g.name)).toEqual(['Fight', 'Night camp', 'Rain'])
    expect(view.find((g) => g.id === rain.id)?.itemIds).toEqual(['a2'])

    library.deleteGroup(fight.id)
    expect(library.view().groups.some((g) => g.id === fight.id)).toBe(false)
    // The sound itself stays.
    expect(library.view().sfxPads.some((p) => p.id === pad.id)).toBe(true)
    expect(() => library.renameGroup(fight.id, 'x')).toThrow(AppError)
    library.flush()
  })

  it('drops deleted sounds from every group', () => {
    const library = new LibraryService(paths())
    for (const t of [track('a1', 'ambience'), track('s1', 'sfx')]) library.addTrack(t)
    const pad = library.createPad('s1', 'Door', 'other')
    library.createGroup('sfx', 'Fight', [pad.id])
    library.createGroup('ambience', 'Rain', ['a1'])
    library.deletePad(pad.id)
    library.deleteTrack('a1')
    expect(library.view().groups.map((g) => g.itemIds)).toEqual([[], []])
    library.flush()
  })

  it('keeps a sound in one group at a time, moving it when it joins another', () => {
    const library = new LibraryService(paths())
    for (const t of [track('a1', 'ambience'), track('a2', 'ambience'), track('s1', 'sfx')]) library.addTrack(t)
    const pad = library.createPad('s1', 'Door', 'other')
    const items = (id: string): string[] => library.view().groups.find((g) => g.id === id)!.itemIds

    const rain = library.createGroup('ambience', 'Rain', ['a1', 'a2'])
    const camp = library.createGroup('ambience', 'Camp', ['a1'])
    expect(items(rain.id)).toEqual(['a2'])
    expect(items(camp.id)).toEqual(['a1'])

    library.setGroupItems(rain.id, ['a1'], [])
    expect(items(rain.id)).toEqual(['a2', 'a1'])
    expect(items(camp.id)).toEqual([])

    // The SFX board has its own groups; moving a pad leaves the ambience groups alone.
    const fight = library.createGroup('sfx', 'Fight', [pad.id])
    const doors = library.createGroup('sfx', 'Doors', [pad.id])
    expect(items(fight.id)).toEqual([])
    expect(items(doors.id)).toEqual([pad.id])
    expect(items(rain.id)).toEqual(['a2', 'a1'])
    library.flush()
  })

  it('marks pads and ambience loops as favorites without moving them out of their group', () => {
    const library = new LibraryService(paths())
    for (const t of [track('a1', 'ambience'), track('s1', 'sfx')]) library.addTrack(t)
    const pad = library.createPad('s1', 'Door', 'other')
    expect(pad.favorite).toBe(false)
    const doors = library.createGroup('sfx', 'Doors', [pad.id])
    const rain = library.createGroup('ambience', 'Rain', ['a1'])

    library.updatePad(pad.id, { favorite: true })
    library.updateTrack('a1', { favorite: true })
    library.flush()

    const opened = new LibraryService(paths())
    expect(opened.getPad(pad.id).favorite).toBe(true)
    expect(opened.findTrack('a1')?.favorite).toBe(true)
    expect(opened.view().groups.find((g) => g.id === doors.id)?.itemIds).toEqual([pad.id])
    expect(opened.view().groups.find((g) => g.id === rain.id)?.itemIds).toEqual(['a1'])
    opened.flush()
  })

  it('leaves a sound that 2.3 put in several groups in the first one only', () => {
    const library = new LibraryService(paths())
    for (const t of [track('a1', 'ambience'), track('a2', 'ambience')]) library.addTrack(t)
    const forest = library.createGroup('ambience', 'Forest', ['a1'])
    const camp = library.createGroup('ambience', 'Camp', ['a2'])
    library.flush()

    const raw = JSON.parse(readFileSync(paths().libraryFile, 'utf8')) as { groups: { id: string; itemIds: string[] }[] }
    raw.groups.find((g) => g.id === camp.id)!.itemIds = ['a1', 'a2']
    writeFileSync(paths().libraryFile, JSON.stringify(raw))

    const opened = new LibraryService(paths())
    expect(opened.view().groups.map((g) => [g.id, g.itemIds])).toEqual([
      [forest.id, ['a1']],
      [camp.id, ['a2']]
    ])
    opened.flush()
  })
})

describe('favourites', () => {
  it('are kept on the track, and off for tracks saved before 2.3', () => {
    const library = new LibraryService(paths())
    library.addTrack(track('m1'))
    library.flush()
    const raw = JSON.parse(readFileSync(paths().libraryFile, 'utf8')) as { tracks: Record<string, unknown>[] }
    delete raw.tracks[0]!.favorite
    writeFileSync(paths().libraryFile, JSON.stringify(raw))

    const opened = new LibraryService(paths())
    expect(opened.getTrack('m1').favorite).toBe(false)
    opened.updateTrack('m1', { favorite: true })
    opened.flush()
    expect(new LibraryService(paths()).getTrack('m1').favorite).toBe(true)
  })
})

describe('the SFX press setting', () => {
  it('moves everyone to "press again to stop"', () => {
    expect(SettingsSchema.parse({ schemaVersion: 1 }).playback.sfxPress).toBe('stop')
    // The 2.2 setting is dropped, whatever it was.
    expect(SettingsSchema.parse({ schemaVersion: 1, playback: { sfxRetrigger: 'overlap' } }).playback.sfxPress).toBe('stop')
  })
})

describe('playback in 2.3', () => {
  let library: LibraryService
  let settings: SettingsService
  let playback: PlaybackController
  let inputs: { input: SourceInput; loop: boolean }[]
  let battle: string
  let town: string

  /** Songs and effects end after a few frames (their files are short in this test); loops never end. */
  const factory = (input: SourceInput, loop: boolean): ConstantSource => {
    inputs.push({ input, loop })
    return new ConstantSource(0.1, loop ? Number.POSITIVE_INFINITY : 5)
  }
  const played = (id: string): number => inputs.filter((x) => 'file' in x.input && x.input.file.endsWith(`${id}.mp3`)).length
  const mix = (frames: number): void => {
    for (let i = 0; i < frames; i++) playback.core.mixFrame()
  }
  const sfxLayers = (): number => playback.core.allLayers().filter((l) => l.bus === 'sfx').length
  const setConnected = (on: boolean): void => {
    ;(playback.player.state as { status: string }).status = on ? 'playing' : 'idle'
  }

  beforeEach(() => {
    inputs = []
    library = new LibraryService(paths())
    settings = new SettingsService(paths())
    for (const t of [track('m1'), track('m2'), track('m3'), track('s1', 'sfx')]) library.addTrack(t)
    for (let i = 1; i <= 6; i++) library.addTrack(track(`a${i}`, 'ambience'))
    battle = library.createTab('Battle', 'swords', '#fff').id
    library.addTracksToTab(battle, ['m1', 'm2'])
    library.updateTab(battle, { mode: 'sequential' })
    town = library.createTab('Town', 'castle', '#fff').id
    library.addTracksToTab(town, ['m3'])
    playback = new PlaybackController(library, settings, factory)
  })

  afterEach(() => {
    vi.useRealTimers()
    playback.dispose()
    library.flush()
    settings.flush()
  })

  it('stops a lit pad when it is pressed again, like an ambience switch', () => {
    const pad = library.createPad('s1', 'Horn', 'other')
    playback.triggerSfx(pad.id)
    expect(playback.snapshot().sfx).toEqual([pad.id])
    playback.triggerSfx(pad.id)
    expect(playback.snapshot().sfx).toEqual([])
    // Not in a channel: nothing pulls the mixer, so the sound is removed now instead of waiting to fade.
    expect(sfxLayers()).toBe(0)

    settings.update({ playback: { ...settings.get().playback, sfxPress: 'overlap' } })
    playback.triggerSfx(pad.id)
    playback.triggerSfx(pad.id)
    expect(playback.snapshot().sfx).toEqual([pad.id, pad.id])
  })

  it('fades a stopped sound when the bot is in a channel', () => {
    const pad = library.createPad('s1', 'Horn', 'other')
    setConnected(true)
    playback.triggerSfx(pad.id)
    playback.triggerSfx(pad.id)
    const left = playback.core.allLayers().filter((l) => l.bus === 'sfx')
    expect(left).toHaveLength(1)
    expect(left[0]!.stopping).toBe(true)
    expect(playback.snapshot().sfx).toEqual([])
  })

  it('repeats a pad the set number of times with the gap between plays', () => {
    vi.useFakeTimers()
    const pad = library.updatePad(library.createPad('s1', 'Bell', 'other').id, { repeat: 3, repeatGapSec: 2 })
    playback.triggerSfx(pad.id)
    expect(playback.snapshot().sfxRepeating).toEqual([pad.id])
    for (let play = 1; play <= 3; play++) {
      expect(played('s1')).toBe(play)
      mix(10)
      expect(playback.snapshot().sfx).toEqual([])
      vi.advanceTimersByTime(1999)
      expect(played('s1')).toBe(play)
      vi.advanceTimersByTime(1)
    }
    expect(played('s1')).toBe(3)
    expect(playback.snapshot().sfxRepeating).toEqual([])
  })

  it('repeats "until stopped" until the pad is pressed again', () => {
    vi.useFakeTimers()
    const pad = library.updatePad(library.createPad('s1', 'Drum', 'other').id, { repeat: 0, repeatGapSec: 0 })
    playback.triggerSfx(pad.id)
    for (let i = 0; i < 5; i++) {
      mix(10)
      vi.advanceTimersByTime(0)
    }
    expect(played('s1')).toBe(6)
    // Pressed in the gap between two plays: still lit, and the press stops it.
    mix(10)
    expect(playback.snapshot()).toMatchObject({ sfx: [], sfxRepeating: [pad.id] })
    playback.triggerSfx(pad.id)
    vi.advanceTimersByTime(10_000)
    expect(played('s1')).toBe(6)
    expect(playback.snapshot().sfxRepeating).toEqual([])
  })

  it('Panic and Stop all sound end every repeat', () => {
    vi.useFakeTimers()
    const pad = library.updatePad(library.createPad('s1', 'Drum', 'other').id, { repeat: 0 })
    playback.triggerSfx(pad.id)
    playback.panic()
    vi.advanceTimersByTime(10_000)
    mix(10)
    vi.advanceTimersByTime(10_000)
    expect(played('s1')).toBe(1)
    expect(playback.snapshot().sfxRepeating).toEqual([])
  })

  it('plays queued songs next, before the playlist carries on, and lets them be taken out', () => {
    playback.playTab(battle)
    expect(playback.snapshot().music?.trackId).toBe('m1')
    playback.addToQueue('m3')
    playback.addToQueue('m2')
    playback.addToQueue('a1') // loops are not songs
    expect(playback.snapshot()).toMatchObject({ queued: ['m3', 'm2'], upNext: ['m3', 'm2', 'm2'] })

    playback.removeFromQueue(1)
    playback.next()
    expect(playback.snapshot()).toMatchObject({ music: { trackId: 'm3' }, queued: [], activeTabId: battle })
    playback.next()
    expect(playback.snapshot().music?.trackId).toBe('m2')

    playback.addToQueue('m1')
    playback.stop()
    expect(playback.snapshot().queued).toEqual([])
  })

  it('starts a queued song at once when nothing is playing', () => {
    playback.addToQueue('m2')
    expect(playback.snapshot()).toMatchObject({ music: { trackId: 'm2' }, queued: [] })
  })

  it('plays the same song again under repeat one; Next moves on, Stop or another playlist turns it off', () => {
    playback.playTab(battle)
    playback.setRepeat('one')
    mix(10) // m1 ends on its own
    expect(playback.snapshot()).toMatchObject({ music: { trackId: 'm1' }, repeat: 'one' })
    expect(played('m1')).toBe(2)

    playback.next() // Next always moves on
    expect(playback.snapshot().music?.trackId).toBe('m2')
    mix(10)
    expect(playback.snapshot().music?.trackId).toBe('m2')

    playback.stop()
    expect(playback.snapshot().repeat).toBe('off')

    playback.playOnRepeat('m3', town)
    expect(playback.snapshot()).toMatchObject({ music: { trackId: 'm3' }, repeat: 'one' })
    playback.playTab(battle)
    expect(playback.snapshot().repeat).toBe('off')

    // "Repeat all" is a lasting choice: it stays on for the next playlist, and after a restart.
    playback.setRepeat('all')
    playback.playTab(town)
    expect(playback.snapshot().repeat).toBe('all')
    expect(new PlaybackController(library, settings, factory).snapshot().repeat).toBe('all')
  })

  it('turns on any number of ambience loops', () => {
    for (let i = 1; i <= 6; i++) playback.toggleAmbience(`a${i}`)
    expect(playback.snapshot().ambience).toEqual(['a1', 'a2', 'a3', 'a4', 'a5', 'a6'])
  })

  describe('the queue in 2.4', () => {
    /** A playlist of the three songs, in order. */
    let trio: string
    const songsStarted = (): number => inputs.filter((x) => 'file' in x.input).length
    /** Mixes until the song playing now ends: the next one has started, or the music stopped. */
    const nextSong = (): void => {
      const before = songsStarted()
      for (let i = 0; i < 100 && songsStarted() === before && playback.snapshot().music; i++) playback.core.mixFrame()
    }
    beforeEach(() => {
      trio = library.createTab('Trio', 'music', '#fff').id
      library.addTracksToTab(trio, ['m1', 'm2', 'm3'])
      library.updateTab(trio, { mode: 'sequential' })
    })

    it('plays a playlist once and then goes quiet with repeat off', () => {
      playback.playTab(trio)
      expect(playback.snapshot()).toMatchObject({ music: { trackId: 'm1' }, upcoming: ['m2', 'm3'], contextLoops: false, repeat: 'off' })
      nextSong()
      nextSong()
      expect(playback.snapshot()).toMatchObject({ music: { trackId: 'm3' }, upcoming: [] })
      nextSong()
      expect(playback.snapshot().music).toBeNull()
      expect([played('m1'), played('m2'), played('m3')]).toEqual([1, 1, 1])
    })

    it('starts the playlist over with repeat all', () => {
      playback.setRepeat('all')
      playback.playTab(trio)
      expect(playback.snapshot().contextLoops).toBe(true)
      for (let i = 0; i < 3; i++) nextSong()
      expect(playback.snapshot().music?.trackId).toBe('m1')
      expect(played('m1')).toBe(2)
    })

    it('plays the songs after the one clicked, not the ones before it', () => {
      playback.playTrack('m2', trio)
      expect(playback.snapshot().upcoming).toEqual(['m3'])
      nextSong()
      nextSong()
      expect(playback.snapshot().music).toBeNull()
      expect(played('m1')).toBe(0)
    })

    it('keeps looping a scene set to repeat its songs, and a tab in "loop one" mode, with repeat off', () => {
      const scene = library.createScene('Duel', { musicMode: 'set', queue: ['m1', 'm2'], then: 'repeat', tabId: null })
      playback.playScene(scene.id)
      nextSong()
      nextSong()
      expect(playback.snapshot().music?.trackId).toBe('m1')
      expect(played('m1')).toBe(2)
      expect(playback.snapshot().contextLoops).toBe(true)

      library.updateTab(town, { mode: 'loop_one' })
      playback.playTab(town)
      nextSong()
      nextSong()
      expect(played('m3')).toBe(3)
      expect(playback.snapshot().repeat).toBe('off')
    })

    it('swaps in the new playlist but keeps the songs added by hand', () => {
      playback.playTab(trio)
      playback.addToQueue('m3')
      playback.playTab(battle)
      expect(playback.snapshot()).toMatchObject({ music: { trackId: 'm1' }, queued: ['m3'], upcoming: ['m2'], activeTabId: battle })
      playback.next()
      expect(playback.snapshot().music?.trackId).toBe('m3')
    })

    it('reorders the coming songs of the playlist, and repeat all keeps the new order', () => {
      playback.setRepeat('all')
      playback.playTab(trio)
      playback.moveUpcoming(1, 0)
      expect(playback.snapshot().upcoming).toEqual(['m3', 'm2'])
      // Out of range does nothing.
      playback.moveUpcoming(0, 5)
      expect(playback.snapshot().upcoming).toEqual(['m3', 'm2'])
      const order = [1, 2, 3].map(() => {
        nextSong()
        return playback.snapshot().music?.trackId
      })
      expect(order).toEqual(['m3', 'm2', 'm1'])
      expect(playback.snapshot().upcoming).toEqual(['m3', 'm2'])
    })

    it('clears and reorders the added songs, skips coming ones, and Next after the last song stops', () => {
      playback.playTab(trio)
      playback.addToQueue('m3')
      playback.addToQueue('m2')
      playback.moveInQueue(0, 1)
      expect(playback.snapshot().queued).toEqual(['m2', 'm3'])
      playback.clearQueue()
      expect(playback.snapshot().queued).toEqual([])

      playback.removeUpcoming(0)
      expect(playback.snapshot().upcoming).toEqual(['m3'])
      playback.next()
      expect(playback.snapshot().music?.trackId).toBe('m3')
      playback.next()
      expect(playback.snapshot().music).toBeNull()
      expect(played('m2')).toBe(0)
    })
  })
})
