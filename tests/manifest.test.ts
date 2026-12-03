import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  redact: (s: string) => s
}))

import type { Library } from '../src/shared/types'
import { applyManifest, loadManifest, resetTabFromManifest, type Manifest } from '../src/main/library/manifest'

function manifest(version: number, extraTrack = false): Manifest {
  const tracks: Manifest['tracks'] = [
    { id: 'builtin.amb.fire', file: 'a/fire.ogg', title: 'Fire', kind: 'ambience', tabs: ['builtin.tavern'], durationMs: 1000, gainDb: 0, license: 'CC0-1.0', author: 'x', sourceUrl: 'https://x' },
    { id: 'builtin.sfx.bell', file: 's/bell.ogg', title: 'Bell', kind: 'sfx', tabs: [], durationMs: 500, gainDb: 0, license: 'CC0-1.0', author: 'x', sourceUrl: 'https://x' }
  ]
  if (extraTrack) {
    tracks.push({ id: 'builtin.music.jig', file: 'm/jig.ogg', title: 'Jig', kind: 'music', tabs: ['builtin.tavern'], durationMs: 9000, gainDb: 0, license: 'CC-BY-4.0', author: 'y', sourceUrl: 'https://y' })
  }
  return {
    version,
    tabs: [{ id: 'builtin.tavern', name: { th: 'โรงเตี๊ยม', en: 'Tavern' }, icon: 'beer', color: '#d97706', mode: 'shuffle', ambience: ['builtin.amb.fire'] }],
    tracks,
    sfxPads: [{ id: 'builtin.sfx.bell.pad', trackId: 'builtin.sfx.bell', label: { th: 'ระฆัง', en: 'Bell' }, category: 'town', slot: 1 }]
  }
}

const empty = (): Library => ({ schemaVersion: 2, packVersion: 0, tracks: [], tabs: [], sfxPads: [], scenes: [], scenesSeeded: false, groups: [], groupsSeeded: false })

describe('applyManifest', () => {
  it('seeds tabs, tracks and pads on first run', () => {
    const lib = empty()
    expect(applyManifest(lib, manifest(1))).toBe(true)
    expect(lib.tabs.map((t) => t.id)).toEqual(['builtin.tavern'])
    expect(lib.tabs[0]!.trackIds).toEqual(['builtin.amb.fire'])
    expect(lib.tabs[0]!.ambienceIds).toEqual(['builtin.amb.fire'])
    expect(lib.sfxPads[0]!.slot).toBe(1)
    expect(lib.packVersion).toBe(1)
  })

  it('is a no-op for the same version', () => {
    const lib = empty()
    applyManifest(lib, manifest(1))
    const snapshot = JSON.stringify(lib)
    expect(applyManifest(lib, manifest(1))).toBe(false)
    expect(JSON.stringify(lib)).toBe(snapshot)
  })

  it('adds new built-ins on upgrade without touching user changes', () => {
    const lib = empty()
    applyManifest(lib, manifest(1))
    const tab = lib.tabs[0]!
    tab.name = 'My tavern'
    tab.trackIds = tab.trackIds.filter((id) => id !== 'builtin.amb.fire')
    tab.removedBuiltin = ['builtin.amb.fire']
    lib.tracks[0]!.hidden = true
    lib.sfxPads[0]!.slot = null
    lib.sfxPads.push({ id: 'user-pad', label: 'Mine', trackId: 'u', category: 'other', volume: 1, slot: 1, hidden: false, repeat: 1, repeatGapSec: 0, favorite: false })

    applyManifest(lib, manifest(2, true))
    expect(tab.name).toBe('My tavern')
    expect(tab.trackIds).toEqual(['builtin.music.jig'])
    expect(lib.tracks.find((t) => t.id === 'builtin.amb.fire')!.hidden).toBe(true)
    expect(lib.sfxPads.find((p) => p.id === 'user-pad')!.slot).toBe(1)
  })

  it('inserts a newly shipped tab next to its manifest neighbour', () => {
    const lib = empty()
    applyManifest(lib, manifest(1))
    lib.tabs.push({ ...lib.tabs[0]!, id: 'user-tab', name: 'Mine', source: 'user' })
    const next = manifest(2)
    next.tabs.push({ id: 'builtin.guild', name: { th: 'กิลด์', en: 'Guild' }, icon: 'shield', color: '#b45309', mode: 'shuffle', ambience: [] })
    applyManifest(lib, next)
    expect(lib.tabs.map((t) => t.id)).toEqual(['builtin.tavern', 'builtin.guild', 'user-tab'])
  })

  it('drops built-in tracks that are no longer shipped', () => {
    const lib = empty()
    applyManifest(lib, manifest(1, true))
    applyManifest(lib, manifest(2, false))
    expect(lib.tracks.some((t) => t.id === 'builtin.music.jig')).toBe(false)
    expect(lib.tabs[0]!.trackIds).not.toContain('builtin.music.jig')
  })

  it('copies the source hash so importing the original file is caught as a duplicate', () => {
    const lib = empty()
    const first = manifest(1)
    first.tracks[0]!.sourceHash = 'abc'
    applyManifest(lib, first)
    expect(lib.tracks.find((t) => t.id === 'builtin.amb.fire')!.hash).toBe('abc')
    const next = manifest(2)
    next.tracks[0]!.sourceHash = 'def'
    applyManifest(lib, next)
    expect(lib.tracks.find((t) => t.id === 'builtin.amb.fire')!.hash).toBe('def')
  })

  it('drops the Thai half of an old "English / Thai" name, but keeps names the DM changed', () => {
    const lib = empty()
    applyManifest(lib, manifest(3, true))
    lib.tracks.find((t) => t.id === 'builtin.amb.fire')!.title = 'Fire / กองไฟ'
    lib.tracks.find((t) => t.id === 'builtin.music.jig')!.title = 'My favourite jig'
    applyManifest(lib, manifest(4, true))
    expect(lib.tracks.find((t) => t.id === 'builtin.amb.fire')!.title).toBe('Fire')
    expect(lib.tracks.find((t) => t.id === 'builtin.music.jig')!.title).toBe('My favourite jig')
  })

  it('does not steal a quick slot the user already uses', () => {
    const lib = empty()
    lib.sfxPads.push({ id: 'user-pad', label: 'Mine', trackId: 'u', category: 'other', volume: 1, slot: 1, hidden: false, repeat: 1, repeatGapSec: 0, favorite: false })
    applyManifest(lib, manifest(1))
    expect(lib.sfxPads.find((p) => p.id === 'builtin.sfx.bell.pad')!.slot).toBeNull()
  })
})

describe('shipped default pack', () => {
  const dir = join(__dirname, '..', 'resources', 'default-library')
  const shipped = loadManifest(dir)!

  it('parses, and every file exists with a source hash', () => {
    expect(shipped).not.toBeNull()
    for (const t of shipped.tracks) {
      expect(existsSync(join(dir, t.file)), t.file).toBe(true)
      expect(t.sourceHash, t.id).toMatch(/^[0-9a-f]{64}$/)
      expect(t.license).toBe('CC0-1.0')
    }
  })

  it('names every sound in one language (English), never "English / Thai"', () => {
    for (const t of shipped.tracks) expect(t.title, t.id).not.toMatch(/[฀-๿]| \/ /)
  })

  it('gives every SFX a pad, with unique quick slots', () => {
    const sfx = shipped.tracks.filter((t) => t.kind === 'sfx').map((t) => t.id)
    expect(shipped.sfxPads.map((p) => p.trackId).sort()).toEqual([...sfx].sort())
    const slots = shipped.sfxPads.map((p) => p.slot).filter((s) => s !== null)
    expect(new Set(slots).size).toBe(slots.length)
  })

  it('upgrades a v2 library without losing user tabs, dropping the synthesized sounds', () => {
    const lib = empty()
    applyManifest(lib, manifest(2))
    lib.tabs.push({ ...lib.tabs[0]!, id: 'user-tab', name: 'Mine', source: 'user', trackIds: ['u1'] })
    applyManifest(lib, shipped)
    expect(lib.tabs.some((t) => t.id === 'user-tab')).toBe(true)
    expect(lib.tracks.some((t) => t.id === 'builtin.sfx.bell')).toBe(false)
    const tavern = lib.tabs.find((t) => t.id === 'builtin.tavern')!
    expect(tavern.trackIds).toContain('builtin.amb.tavern-crowd')
  })
})

describe('resetTabFromManifest', () => {
  it('restores shipped state and keeps user-added tracks', () => {
    const lib = empty()
    applyManifest(lib, manifest(1, true))
    const tab = lib.tabs[0]!
    tab.name = 'Renamed'
    tab.hidden = true
    tab.trackIds = ['user-track']
    tab.removedBuiltin = ['builtin.amb.fire', 'builtin.music.jig']
    resetTabFromManifest(lib, manifest(1, true), 'builtin.tavern')
    expect(tab.name).toBe('Tavern') // built-in names are English only since 2.2.1
    expect(tab.hidden).toBe(false)
    expect(tab.trackIds).toEqual(['builtin.amb.fire', 'builtin.music.jig', 'user-track'])
    expect(tab.removedBuiltin).toEqual([])
  })
})
