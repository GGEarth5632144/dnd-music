import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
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

import { Layer, MixCore } from '../src/main/audio/mix-core'
import { backupOnVersionChange, createBackup, listBackups, restoreBackup } from '../src/main/backups'
import { exportSetup, mergeImportedLibrary, mergeImportedSettings, readSetup } from '../src/main/data-transfer'
import { LibraryService } from '../src/main/library/service'
import { migrateLibrary } from '../src/main/migrate'
import type { AppPaths } from '../src/main/paths'
import { SettingsService } from '../src/main/settings'
import { LibrarySchema, SettingsSchema, type Library, type Track } from '../src/shared/types'
import { ConstantSource, FULL_VOLUME, peak } from './helpers'

let work: string

function pathsFor(): AppPaths {
  return {
    userData: join(work, 'appdata'),
    settingsFile: join(work, 'appdata', 'settings.json'),
    tokenFile: join(work, 'appdata', 'bot-token.bin'),
    logsDir: work,
    libraryRoot: join(work, 'lib'),
    libraryFile: join(work, 'lib', 'library.json'),
    filesDir: join(work, 'lib', 'files'),
    defaultLibrary: join(work, 'no-pack')
  } as AppPaths
}

function track(id: string, kind: Track['kind'] = 'music', extra: Partial<Track> = {}): Track {
  return { id, title: id, kind, source: 'user', file: `${id}.mp3`, durationMs: 60_000, gainDb: 0, volume: 1, tags: [], hidden: false, favorite: false, createdAt: 0, ...extra }
}

/** library.json exactly as DND Music 2.0.1 wrote it: imported songs, a custom tab and three kinds of scene. */
function v201Library(): unknown {
  return {
    schemaVersion: 1,
    packVersion: 3,
    tracks: [track('song-a', 'music', { hash: 'a'.repeat(64) }), track('song-b'), track('rain', 'ambience'), track('boom', 'sfx')],
    tabs: [
      { id: 'tab-fight', name: 'Fight', icon: 'swords', color: '#fff', source: 'user', hidden: false, mode: 'sequential', crossfadeMs: null, trackIds: ['song-a', 'song-b'], ambienceIds: [], removedBuiltin: [], createdAt: 1 },
      { id: 'tab-loop', name: 'Loop', icon: 'music', color: '#fff', source: 'user', hidden: false, mode: 'loop_one', crossfadeMs: 2000, trackIds: ['song-b'], ambienceIds: [], removedBuiltin: [], createdAt: 2 }
    ],
    sfxPads: [{ id: 'pad-boom', label: 'Boom', trackId: 'boom', category: 'combat', volume: 1, slot: 3, hidden: false }],
    scenes: [
      { id: 's-start', name: 'Duel', icon: 'swords', music: 'tab', tabId: 'tab-fight', startTrackId: 'song-b', keepAmbience: false, ambienceIds: ['rain'], volumes: { music: 0.5, ambience: 0.7 }, hotkey: 'CommandOrControl+Alt+F1', createdAt: 3 },
      { id: 's-loop', name: 'Loop', icon: 'music', music: 'tab', tabId: 'tab-loop', startTrackId: null, keepAmbience: true, ambienceIds: [], volumes: null, hotkey: '', createdAt: 4 },
      { id: 's-keep', name: 'Rain', icon: 'storm', music: 'keep', tabId: null, startTrackId: null, keepAmbience: false, ambienceIds: ['rain'], volumes: null, hotkey: '', createdAt: 5 },
      { id: 's-stop', name: 'Hush', icon: 'moon', music: 'stop', tabId: null, startTrackId: null, keepAmbience: false, ambienceIds: [], volumes: null, hotkey: '', createdAt: 6 }
    ],
    scenesSeeded: true
  }
}

function v201Settings(): unknown {
  return {
    schemaVersion: 1,
    language: 'th',
    crossfadeMs: 4500,
    volumes: { master: 0.7, music: 0.6, ambience: 0.5, sfx: 1 },
    appearance: { accent: 'orange' },
    hotkeys: { pause: 'CommandOrControl+Alt+9' },
    dmRoleIds: ['123']
  }
}

function writeJson(file: string, data: unknown): void {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, JSON.stringify(data), 'utf8')
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'dnd-safety-'))
})

afterEach(() => {
  rmSync(work, { recursive: true, force: true })
})

describe('updating from 2.0.1', () => {
  it('keeps every song, tab, pad, setting and scene, and the scenes sound the same', () => {
    const paths = pathsFor()
    writeJson(paths.libraryFile, v201Library())
    writeJson(paths.settingsFile, v201Settings())

    const backup = backupOnVersionChange(paths, '2.1.0')
    expect(backup).toMatchObject({ reason: 'update', appVersion: 'older', trackCount: 4, sceneCount: 4 })

    const library = new LibraryService(paths)
    const settings = new SettingsService(paths)
    expect(library.loadIssue).toBeNull()
    expect(settings.loadIssue).toBeNull()

    const view = library.view()
    expect(view.tracks.map((t) => t.id)).toEqual(['song-a', 'song-b', 'rain', 'boom'])
    expect(view.tabs.map((t) => t.id)).toEqual(['tab-fight', 'tab-loop'])
    expect(view.sfxPads[0]).toMatchObject({ id: 'pad-boom', slot: 3 })
    const scene = (id: string) => view.scenes.find((s) => s.id === id)
    // "Fight, start at song-b, in order" becomes [song-b] then the rest of Fight in order.
    expect(scene('s-start')).toMatchObject({ musicMode: 'set', queue: ['song-b'], then: 'sequential', tabId: 'tab-fight', ambienceIds: ['rain'], volumes: { music: 0.5, ambience: 0.7 }, hotkey: 'CommandOrControl+Alt+F1' })
    // "Loop one" without a start track repeated the tab's first song.
    expect(scene('s-loop')).toMatchObject({ musicMode: 'set', queue: ['song-b'], then: 'repeat', keepAmbience: true })
    expect(scene('s-keep')).toMatchObject({ musicMode: 'keep', ambienceIds: ['rain'] })
    expect(scene('s-stop')).toMatchObject({ musicMode: 'set', queue: [], then: 'stop' })

    expect(settings.get()).toMatchObject({ language: 'th', crossfadeMs: 4500, dmRoleIds: ['123'] })
    expect(settings.get().volumes).toEqual({ master: 0.7, music: 0.6, ambience: 0.5, sfx: 1 })
    expect(settings.get().appearance.accent).toBe('orange')
    expect(settings.get().hotkeys.pause).toBe('CommandOrControl+Alt+9')

    // Written back in the new format only after the backup exists, and only once.
    library.flush()
    settings.flush()
    expect(backupOnVersionChange(paths, '2.1.0')).toBeNull()
    expect(listBackups(paths)).toHaveLength(1)
  })

  it('restores the 2.0.1 files from the update backup', () => {
    const paths = pathsFor()
    writeJson(paths.libraryFile, v201Library())
    writeJson(paths.settingsFile, v201Settings())
    const backup = backupOnVersionChange(paths, '2.1.0')!
    const library = new LibraryService(paths)
    library.deleteTrack('song-a')
    library.freeze()
    restoreBackup(paths, backup.id, '2.1.0')
    expect(JSON.parse(readFileSync(paths.libraryFile, 'utf8'))).toEqual(v201Library())
    // The state before the restore was kept too, so the restore can be undone.
    expect(listBackups(paths).map((b) => b.reason).sort()).toEqual(['restore', 'update'])
  })

  it('backs up again after going back to 2.0.1 and updating once more', () => {
    const paths = pathsFor()
    writeJson(paths.libraryFile, v201Library())
    writeJson(paths.settingsFile, v201Settings())
    expect(backupOnVersionChange(paths, '2.1.0')).not.toBeNull()
    // Starting 2.1.0 again with the same old file makes no new copy.
    expect(backupOnVersionChange(paths, '2.1.0')).toBeNull()
    // 2.0.1 changed the library (it does not update the marker), then 2.1.0 starts again.
    const changed = v201Library() as { tracks: unknown[] }
    changed.tracks.pop()
    writeJson(paths.libraryFile, changed)
    expect(backupOnVersionChange(paths, '2.1.0')).toMatchObject({ reason: 'update', appVersion: 'older', trackCount: 3 })
    expect(listBackups(paths)).toHaveLength(2)
  })

  it('keeps the newest update backup while pruning old ones', () => {
    const paths = pathsFor()
    writeJson(paths.settingsFile, v201Settings())
    createBackup(paths, 'update', '2.0.1', 1000)
    for (let i = 0; i < 8; i++) createBackup(paths, 'manual', '2.1.0', 2000 + i)
    const all = listBackups(paths)
    expect(all).toHaveLength(5)
    expect(all.some((b) => b.reason === 'update')).toBe(true)
  })

  it('restores the oldest backup even when the safety copy prunes it (2.1.1 fix)', () => {
    const paths = pathsFor()
    writeJson(paths.libraryFile, { ...(v201Library() as object), schemaVersion: 2, scenes: [] })
    writeJson(paths.settingsFile, { ...(v201Settings() as object), crossfadeMs: 1111 })
    const oldest = createBackup(paths, 'manual', '2.1.0', 1000)!
    writeJson(paths.settingsFile, { ...(v201Settings() as object), crossfadeMs: 2222 })
    for (let i = 0; i < 4; i++) createBackup(paths, 'manual', '2.1.0', 2000 + i)
    expect(listBackups(paths)).toHaveLength(5)
    restoreBackup(paths, oldest.id, '2.1.0')
    expect(JSON.parse(readFileSync(paths.settingsFile, 'utf8')).crossfadeMs).toBe(1111)
  })

  it('keeps the last backup an older version can read, after a later update and many more backups (2.1.1 fix)', () => {
    const paths = pathsFor()
    writeJson(paths.libraryFile, v201Library())
    writeJson(paths.settingsFile, v201Settings())
    const forRollback = backupOnVersionChange(paths, '2.1.0')!
    new LibraryService(paths).updateScene('s-keep', { hotkey: '' }) // written back in the new format
    writeJson(paths.libraryFile, migrateLibrary(v201Library()))
    backupOnVersionChange(paths, '2.1.1')
    for (let i = 0; i < 8; i++) createBackup(paths, 'manual', '2.1.1', Date.now() + 1000 + i)
    const ids = listBackups(paths).map((b) => b.id)
    expect(ids).toHaveLength(5)
    expect(ids).toContain(forRollback.id)
  })
})

describe('damaged files', () => {
  it('drops only the broken entries of a library and keeps a copy of the original', () => {
    const paths = pathsFor()
    const raw = v201Library() as { tracks: unknown[]; scenes: unknown[] }
    raw.tracks.push({ id: 'broken', title: '' })
    raw.scenes.push({ id: 'bad-scene' })
    writeJson(paths.libraryFile, raw)
    const library = new LibraryService(paths)
    expect(library.loadIssue).toMatchObject({ kind: 'salvaged', dropped: 2 })
    expect(library.view().tracks).toHaveLength(4)
    expect(library.view().scenes).toHaveLength(4)
    expect(readdirSync(join(work, 'lib')).some((f) => f.startsWith('library.json.unreadable-'))).toBe(true)
  })

  it('resets only the settings group that is broken', () => {
    const paths = pathsFor()
    writeJson(paths.settingsFile, { ...(v201Settings() as object), crossfadeMs: 'loud', appearance: { accent: 'not-a-colour' } })
    const settings = new SettingsService(paths)
    expect(settings.loadIssue).toMatchObject({ kind: 'salvaged', dropped: 2 })
    expect(settings.get()).toMatchObject({ language: 'th', crossfadeMs: 3000, dmRoleIds: ['123'] })
    expect(settings.get().appearance.accent).toBe('indigo')
    // Written back at once, so the next start shows no notice and keeps no second copy (2.1.1 fix).
    expect(new SettingsService(paths).loadIssue).toBeNull()
    expect(readdirSync(join(work, 'appdata')).filter((f) => f.startsWith('settings.json.unreadable-'))).toHaveLength(1)
  })

  it('keeps a file that is not JSON at all aside and starts fresh', () => {
    const paths = pathsFor()
    mkdirSync(join(work, 'lib'), { recursive: true })
    writeFileSync(paths.libraryFile, '{"tracks": [', 'utf8')
    const library = new LibraryService(paths)
    expect(library.loadIssue).toMatchObject({ kind: 'unreadable' })
    expect(library.view().tracks).toEqual([])
    expect(readdirSync(join(work, 'lib')).some((f) => f.startsWith('library.json.corrupt-'))).toBe(true)
  })

  it('turns Thai mood tags from older versions into English, keeping other tags', () => {
    const raw = v201Library() as { tracks: { tags: string[] }[] }
    raw.tracks[0]!.tags = ['ยุคกลาง', 'สนุก', 'celtic', 'medieval', 'constructor', 'ป่าลึก']
    const out = migrateLibrary(raw) as { tracks: { tags: string[] }[] }
    expect(out.tracks[0]!.tags).toEqual(['medieval', 'happy', 'celtic', 'constructor', 'ป่าลึก'])
    expect(migrateLibrary(out)).toEqual(out)
  })

  it('keeps only the English half of built-in Thai/English names', () => {
    const raw = v201Library() as Record<string, unknown>
    raw.tabs = [
      { ...(raw.tabs as object[])[0], name: { th: 'เมือง', en: 'Town' } },
      ...(raw.tabs as object[]).slice(1)
    ]
    raw.sfxPads = [{ id: 'p1', trackId: 'x', label: { th: 'ฟันดาบ', en: 'Sword slash' }, category: 'combat', volume: 1, slot: null, hidden: false }, { id: 'p2', trackId: 'x', label: 'ดาบของฉัน', category: 'combat', volume: 1, slot: null, hidden: false }]
    const out = migrateLibrary(raw) as { tabs: { name: unknown }[]; sfxPads: { label: unknown }[]; scenes: { name: unknown }[] }
    expect(out.tabs[0]!.name).toBe('Town')
    expect(out.sfxPads.map((p) => p.label)).toEqual(['Sword slash', 'ดาบของฉัน'])
    expect(out.scenes.every((s) => typeof s.name === 'string')).toBe(true)
    expect(migrateLibrary(out)).toEqual(out)
  })

  it('migrates scenes idempotently', () => {
    const once = migrateLibrary(v201Library())
    expect(migrateLibrary(once)).toEqual(once)
    expect(LibrarySchema.safeParse(once).success).toBe(true)
  })
})

describe('export and import', () => {
  it('round-trips a setup with its audio files', async () => {
    const paths = pathsFor()
    mkdirSync(paths.filesDir, { recursive: true })
    writeFileSync(join(paths.filesDir, 'song-a.mp3'), 'AUDIO-A')
    writeFileSync(join(paths.filesDir, 'stray.mp3'), 'NOT IN LIBRARY')
    const library = LibrarySchema.parse(migrateLibrary(v201Library()))
    const settings = SettingsSchema.parse(v201Settings())
    const target = join(work, 'setup.dndmusic')
    await exportSetup(target, { library, settings, appVersion: '2.1.0', includeAudio: true }, { libraryRoot: paths.libraryRoot, filesDir: paths.filesDir, sceneImagesDir: join(paths.libraryRoot, 'scene-images') }, () => undefined)
    expect(existsSync(target)).toBe(true)
    const setup = await readSetup(target)
    expect(setup.manifest.includesAudio).toBe(true)
    expect(setup.library.scenes).toHaveLength(4)
    expect(setup.files.map((f) => f.name)).toEqual(['song-a.mp3'])
  })

  it('without audio matches songs by content and keeps this PC\'s own songs', () => {
    const imported = LibrarySchema.parse(migrateLibrary(v201Library()))
    const current: Library = {
      ...LibrarySchema.parse({ schemaVersion: 2 }),
      tracks: [track('local-a', 'music', { hash: 'a'.repeat(64), file: 'local-a.mp3' }), track('mine')]
    }
    const merged = mergeImportedLibrary(imported, current, false)
    // song-a exists here under another file name; song-b does not exist here and is dropped.
    expect(merged.tracks.find((t) => t.id === 'song-a')?.file).toBe('local-a.mp3')
    expect(merged.tracks.some((t) => t.id === 'song-b')).toBe(false)
    expect(merged.tracks.some((t) => t.id === 'mine')).toBe(true)
    expect(merged.tabs.find((t) => t.id === 'tab-fight')?.trackIds).toEqual(['song-a'])
    // Scenes drop what did not come across: song-b was the Duel's first song and the Loop's only song,
    // and the rain loop is gone too (2.1.1 fix).
    const scene = (id: string) => merged.scenes.find((s) => s.id === id)!
    expect(scene('s-start')).toMatchObject({ queue: [], then: 'sequential', tabId: 'tab-fight', ambienceIds: [] })
    expect(scene('s-loop')).toMatchObject({ musicMode: 'keep', queue: [] })
  })

  it('keeps this PC\'s device, startup and Discord role settings', () => {
    const imported = SettingsSchema.parse({ ...(v201Settings() as object), previewDeviceId: 'their-speakers', launchAtLogin: true, dmRoleIds: ['999'] })
    const current = SettingsSchema.parse({ schemaVersion: 1, previewDeviceId: 'my-headset', launchAtLogin: false, dmRoleIds: ['123'] })
    expect(mergeImportedSettings(imported, current)).toMatchObject({ previewDeviceId: 'my-headset', launchAtLogin: false, dmRoleIds: ['123'], crossfadeMs: 4500 })
  })
})

describe('pause', () => {
  it('fades a held layer out, freezes it, and keeps effects playing', () => {
    const core = new MixCore(FULL_VOLUME)
    const music = new Layer('m', 'music', new ConstantSource(0.5), 1, 0)
    core.add(music)
    core.mixFrame()
    const played = music.framesPlayed
    music.hold(100) // 5 frames
    for (let i = 0; i < 6; i++) core.mixFrame()
    expect(music.frozen).toBe(true)
    const frozenAt = music.framesPlayed
    expect(frozenAt).toBeGreaterThan(played)
    expect(peak(core.mixFrame())).toBe(0)
    expect(music.framesPlayed).toBe(frozenAt)
    expect(core.audibleCount).toBe(0)

    core.add(new Layer('s', 'sfx', new ConstantSource(0.4), 1, 0))
    expect(core.audibleCount).toBe(1)
    expect(peak(core.mixFrame())).toBeGreaterThan(0.3)

    music.release(0)
    core.mixFrame()
    // It continues from where it stopped.
    expect(music.framesPlayed).toBe(frozenAt + 1)
  })

  it('ends a paused layer that is stopped', () => {
    const ended: string[] = []
    const core = new MixCore(FULL_VOLUME, { onLayerEnded: (l) => ended.push(l.id) })
    const music = new Layer('m', 'music', new ConstantSource(0.5), 1, 0)
    core.add(music)
    music.hold(0)
    core.mixFrame()
    music.stop(1000)
    core.mixFrame()
    expect(ended).toEqual(['m'])
  })
})
