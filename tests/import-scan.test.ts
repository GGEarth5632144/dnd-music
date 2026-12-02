import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  redact: (s: string) => s
}))

import ffmpegPath from 'ffmpeg-static'
import type { AppPaths } from '../src/main/paths'
import { Importer, runPool } from '../src/main/library/importer'
import { LibraryService } from '../src/main/library/service'

let work: string
let music: string
let paths: AppPaths

/** Writes a short sine-wave mp3 with optional ID3 tags. */
let freq = 300
function tone(target: string, seconds: number, tags: Record<string, string> = {}): void {
  freq += 37 // every fixture gets different audio, so content hashes differ
  mkdirSync(dirname(target), { recursive: true })
  const meta = Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`])
  const r = spawnSync(ffmpegPath!, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=${seconds}`, ...meta, '-b:a', '64k', target])
  if (r.status !== 0) throw new Error(String(r.stderr))
}

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'dnd-import-'))
  music = join(work, 'DM Music')
  tone(join(music, 'Battle', 'track01.mp3'), 20)
  tone(join(music, 'Battle', 'track02.mp3'), 20)
  tone(join(music, 'โรงเตี๊ยม', 'lute song.mp3'), 20)
  tone(join(music, 'Session 12', 'mystery_theme.mp3'), 20)
  tone(join(music, 'Session 12', 'opening.mp3'), 20, { title: 'Merry Feast', genre: 'Celtic' })
  tone(join(music, 'SFX', 'door.mp3'), 2)
  tone(join(music, 'Ambience', 'crowd.mp3'), 20)
  copyFileSync(join(music, 'Battle', 'track01.mp3'), join(music, 'Session 12', 'copy of track01.mp3'))
  writeFileSync(join(music, 'notes.txt'), 'not audio')

  const libraryRoot = join(work, 'library')
  paths = {
    userData: work,
    settingsFile: join(work, 'settings.json'),
    tokenFile: join(work, 'token.bin'),
    logsDir: work,
    libraryRoot,
    libraryFile: join(libraryRoot, 'library.json'),
    filesDir: join(libraryRoot, 'files'),
    defaultLibrary: join(__dirname, '..', 'resources', 'default-library')
  }
}, 60_000)

afterAll(() => {
  rmSync(work, { recursive: true, force: true })
})

describe('runPool', () => {
  it('limits concurrency and stops when asked', async () => {
    let active = 0
    let peak = 0
    const seen: number[] = []
    await runPool(
      Array.from({ length: 20 }, (_, i) => i),
      3,
      async (i) => {
        active++
        peak = Math.max(peak, active)
        seen.push(i)
        await new Promise((r) => setTimeout(r, 5))
        active--
      },
      () => seen.length >= 7
    )
    expect(peak).toBeLessThanOrEqual(3)
    expect(seen.length).toBeLessThan(20)
  })
})

describe('folder import with review', () => {
  it('scans a folder, guesses tabs/kinds/tags, then imports the reviewed choices', async () => {
    const library = new LibraryService(paths)
    const importer = new Importer(library, paths)
    const progress = vi.fn()

    const scan = await importer.scan([music], { language: 'th', fallback: { type: 'none' } }, progress)
    expect(scan.roots).toEqual(['DM Music'])
    expect(scan.items).toHaveLength(8) // notes.txt is skipped inside folders
    const by = (rel: string) => scan.items.find((i) => i.relPath.replaceAll('\\', '/') === rel)!

    expect(by('Battle/track01.mp3').suggestion.tab).toEqual({ type: 'existing', tabId: 'builtin.combat' })
    expect(by('โรงเตี๊ยม/lute song.mp3').suggestion.tab).toEqual({ type: 'existing', tabId: 'builtin.tavern' })
    expect(by('Session 12/mystery_theme.mp3').suggestion.tab).toEqual({ type: 'existing', tabId: 'builtin.mystery' })
    // The file name stays the title (it is what the DM sees); the embedded title still steers the tab.
    expect(by('Session 12/opening.mp3').suggestion).toMatchObject({ title: 'opening', tab: { type: 'existing', tabId: 'builtin.tavern' } })
    expect(by('SFX/door.mp3').suggestion.kind).toBe('sfx')
    expect(by('Ambience/crowd.mp3').suggestion.kind).toBe('ambience')
    expect(by('Battle/track01.mp3').durationMs).toBeGreaterThan(19_000)
    expect(by('Session 12/copy of track01.mp3').errorCode).toBe('library.duplicateInBatch')
    expect(progress).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'scan', done: 8, total: 8 }))

    const chosen = scan.items.filter((i) => !i.errorCode && !i.relPath.includes('track02'))
    const result = await importer.importReviewed(
      chosen.map((i) => ({
        path: i.path,
        hash: i.hash,
        title: i.suggestion.title,
        kind: i.suggestion.kind,
        // Put the mystery theme into a brand new tab to exercise tab creation.
        tab: i.relPath.includes('mystery') ? { type: 'new' as const, name: 'Session 12' } : i.suggestion.tab,
        tags: [...i.suggestion.tags, 'dm-pick']
      })),
      vi.fn()
    )
    expect(result.failed).toEqual([])
    expect(result.cancelled).toBe(false)
    expect(result.imported).toHaveLength(chosen.length)
    const view = library.view()
    // Only "Session 12" (chosen in the review) is new; the crowd loop went to the Tavern tab.
    const created = view.tabs.filter((t) => result.createdTabIds.includes(t.id)).map((t) => t.name)
    expect(created).toEqual(['Session 12'])
    const crowd = view.tracks.find((t) => t.originalName === 'crowd.mp3')!
    expect(view.tabs.find((t) => t.id === 'builtin.tavern')!.trackIds).toContain(crowd.id)
    const combat = view.tabs.find((t) => t.id === 'builtin.combat')!
    const track01 = view.tracks.find((t) => t.originalName === 'track01.mp3')!
    expect(combat.trackIds).toContain(track01.id)
    expect(track01.tags).toContain('dm-pick')
    expect(view.sfxPads.some((p) => p.trackId === view.tracks.find((t) => t.originalName === 'door.mp3')!.id)).toBe(true)
    expect(readdirSync(paths.filesDir)).toHaveLength(chosen.length)

    // A second scan of the same folder marks everything already imported as a duplicate.
    const again = await importer.scan([music], { language: 'th', fallback: { type: 'none' } }, vi.fn())
    expect(again.items.find((i) => i.relPath.endsWith('track01.mp3') && !i.relPath.includes('copy'))!.duplicateOf).toBe(track01.id)
    library.flush()
  }, 120_000)

  it('stops early when cancelled and keeps what was already imported', async () => {
    const library = new LibraryService({ ...paths, libraryFile: join(work, 'lib2', 'library.json'), filesDir: join(work, 'lib2', 'files') })
    const importer = new Importer(library, paths)
    const scan = await importer.scan([music], { language: 'en', fallback: { type: 'none' } }, vi.fn())
    const items = scan.items
      .filter((i) => !i.errorCode)
      .map((i) => ({ path: i.path, hash: i.hash, title: i.suggestion.title, kind: i.suggestion.kind, tab: i.suggestion.tab, tags: [] }))
    const pending = importer.importReviewed(items, () => importer.cancel())
    const result = await pending
    expect(result.cancelled).toBe(true)
    expect(result.imported.length).toBeLessThan(items.length)
  }, 120_000)
})
