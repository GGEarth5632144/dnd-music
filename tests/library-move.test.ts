import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  redact: (s: string) => s
}))

import { LibraryService } from '../src/main/library/service'
import type { Track } from '../src/shared/types'

let work: string
let library: LibraryService

function track(id: string, kind: Track['kind'] = 'music'): Track {
  return { id, title: id, kind, source: 'user', file: `${id}.mp3`, durationMs: 1000, gainDb: 0, volume: 1, tags: ['old'], hidden: false, favorite: false, createdAt: 0 }
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'dnd-move-'))
  library = new LibraryService({
    userData: work,
    settingsFile: join(work, 's.json'),
    tokenFile: join(work, 't.bin'),
    logsDir: work,
    libraryRoot: work,
    libraryFile: join(work, 'library.json'),
    filesDir: join(work, 'files'),
    defaultLibrary: join(__dirname, '..', 'resources', 'default-library')
  })
  for (const id of ['a', 'b']) library.addTrack(track(id))
  library.addTrack(track('amb', 'ambience'))
  library.addTrack(track('fx', 'sfx'))
})

afterEach(() => {
  library.flush()
  rmSync(work, { recursive: true, force: true })
})

const tab = (id: string) => library.view().tabs.find((t) => t.id === id)!

describe('moving tracks between tabs', () => {
  it('moves from one tab to another', () => {
    library.addTracksToTab('builtin.tavern', ['a', 'b', 'amb'])
    library.updateTab('builtin.tavern', { ambienceIds: ['amb'] })
    library.moveTracks(['a', 'amb'], 'builtin.tavern', 'builtin.combat', 'move')
    expect(tab('builtin.tavern').trackIds).toContain('b')
    expect(tab('builtin.tavern').trackIds).not.toEqual(expect.arrayContaining(['a']))
    expect(tab('builtin.tavern').trackIds).not.toContain('amb')
    expect(tab('builtin.tavern').ambienceIds).not.toContain('amb')
    expect(tab('builtin.combat').trackIds).toEqual(expect.arrayContaining(['a', 'amb']))
  })

  it('copies without removing from the source', () => {
    library.addTracksToTab('builtin.tavern', ['a'])
    library.moveTracks(['a'], 'builtin.tavern', 'builtin.rest', 'copy')
    expect(tab('builtin.tavern').trackIds).toContain('a')
    expect(tab('builtin.rest').trackIds).toContain('a')
  })

  it('without a source tab, "move" leaves the track only in the target', () => {
    library.addTracksToTab('builtin.tavern', ['a'])
    library.addTracksToTab('builtin.town', ['a'])
    library.moveTracks(['a'], null, 'builtin.boss', 'move')
    expect(tab('builtin.tavern').trackIds).not.toContain('a')
    expect(tab('builtin.town').trackIds).not.toContain('a')
    expect(tab('builtin.boss').trackIds).toContain('a')
  })

  it('ignores sound effects and unknown ids', () => {
    library.moveTracks(['fx', 'nope', 'b'], null, 'builtin.combat', 'move')
    expect(tab('builtin.combat').trackIds).toContain('b')
    expect(tab('builtin.combat').trackIds).not.toContain('fx')
    expect(tab('builtin.combat').trackIds).not.toContain('nope')
  })

  it('does not duplicate a track already in the target', () => {
    library.addTracksToTab('builtin.combat', ['a'])
    library.moveTracks(['a'], null, 'builtin.combat', 'copy')
    expect(tab('builtin.combat').trackIds.filter((id) => id === 'a')).toHaveLength(1)
  })
})

describe('bulk tags', () => {
  it('adds and removes tags on many tracks', () => {
    library.tagTracks(['a', 'b'], ['epic', 'boss fight'], ['OLD'])
    const tags = library.view().tracks.filter((t) => t.id === 'a' || t.id === 'b').map((t) => t.tags)
    expect(tags).toEqual([
      ['epic', 'boss fight'],
      ['epic', 'boss fight']
    ])
  })
})
