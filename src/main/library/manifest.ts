import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { displayName, PLAYBACK_MODES, QUICK_SLOTS, SFX_CATEGORIES, TRACK_KINDS, type Library, type Tab } from '@shared/types'
import { logger } from '../logger'

const Localized = z.object({ th: z.string(), en: z.string() })

export const ManifestSchema = z.object({
  version: z.number().int().positive(),
  tabs: z.array(
    z.object({
      id: z.string(),
      name: Localized,
      icon: z.string(),
      color: z.string(),
      mode: z.enum(PLAYBACK_MODES).default('shuffle'),
      ambience: z.array(z.string()).default([])
    })
  ),
  tracks: z.array(
    z.object({
      id: z.string(),
      file: z.string(),
      title: z.string(),
      kind: z.enum(TRACK_KINDS),
      tabs: z.array(z.string()).default([]),
      durationMs: z.number().int().nonnegative(),
      gainDb: z.number().default(0),
      license: z.string(),
      author: z.string(),
      sourceUrl: z.string(),
      /** SHA-256 of the original source file, so importing that same file later is caught as a duplicate. */
      sourceHash: z.string().optional()
    })
  ),
  sfxPads: z
    .array(
      z.object({
        id: z.string(),
        trackId: z.string(),
        label: Localized,
        category: z.enum(SFX_CATEGORIES),
        slot: z.number().int().min(1).max(QUICK_SLOTS).nullable().default(null)
      })
    )
    .default([])
})
export type Manifest = z.infer<typeof ManifestSchema>

export function loadManifest(dir: string): Manifest | null {
  const file = join(dir, 'manifest.json')
  if (!existsSync(file)) {
    logger.warn(`Default pack manifest not found at ${file}`)
    return null
  }
  try {
    return ManifestSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
  } catch (error) {
    logger.error('Default pack manifest is invalid', error)
    return null
  }
}

function builtinMembers(manifest: Manifest, tabId: string): string[] {
  return manifest.tracks.filter((t) => t.tabs.includes(tabId)).map((t) => t.id)
}

/**
 * Brings built-in tabs, tracks and SFX pads up to the manifest version without touching user changes:
 * new items are added, items the user hid or removed stay that way, and built-in items no longer shipped are dropped.
 * Returns true when the library changed.
 */
export function applyManifest(library: Library, manifest: Manifest, now = Date.now()): boolean {
  if (manifest.version <= library.packVersion) return false

  const shippedTrackIds = new Set(manifest.tracks.map((t) => t.id))
  const dropped = new Set(library.tracks.filter((t) => t.source === 'builtin' && !shippedTrackIds.has(t.id)).map((t) => t.id))
  if (dropped.size > 0) {
    library.tracks = library.tracks.filter((t) => !dropped.has(t.id))
    library.sfxPads = library.sfxPads.filter((p) => !dropped.has(p.trackId))
    for (const tab of library.tabs) {
      tab.trackIds = tab.trackIds.filter((id) => !dropped.has(id))
      tab.ambienceIds = tab.ambienceIds.filter((id) => !dropped.has(id))
    }
  }

  const existingTracks = new Map(library.tracks.map((t) => [t.id, t]))
  for (const mt of manifest.tracks) {
    const existing = existingTracks.get(mt.id)
    if (existing) {
      // Keep user edits (title, volume, tags, hidden) but refresh technical fields.
      // Packs before version 4 named ambience "English / Thai"; a name the DM never changed takes the English one.
      if (existing.title.startsWith(`${mt.title} / `)) existing.title = mt.title
      existing.file = mt.file
      existing.durationMs = mt.durationMs
      existing.gainDb = mt.gainDb
      existing.license = mt.license
      existing.author = mt.author
      existing.sourceUrl = mt.sourceUrl
      existing.hash = mt.sourceHash
      continue
    }
    library.tracks.push({
      id: mt.id,
      title: mt.title,
      kind: mt.kind,
      source: 'builtin',
      file: mt.file,
      durationMs: mt.durationMs,
      gainDb: mt.gainDb,
      volume: 1,
      tags: [],
      license: mt.license,
      author: mt.author,
      sourceUrl: mt.sourceUrl,
      hash: mt.sourceHash,
      hidden: false,
      favorite: false,
      createdAt: now
    })
  }

  const existingTabs = new Map(library.tabs.map((t) => [t.id, t]))
  for (const mt of manifest.tabs) {
    const members = builtinMembers(manifest, mt.id)
    const tab = existingTabs.get(mt.id)
    if (!tab) {
      const created: Tab = {
        id: mt.id,
        name: displayName(mt.name),
        icon: mt.icon,
        color: mt.color,
        source: 'builtin',
        hidden: false,
        mode: mt.mode,
        crossfadeMs: null,
        trackIds: members,
        ambienceIds: mt.ambience.filter((id) => members.includes(id)),
        removedBuiltin: [],
        createdAt: now
      }
      // Place a newly shipped tab right after the built-in tab that precedes it in the manifest,
      // so a pack update adds e.g. "Guild" next to "Tavern" instead of at the far end.
      const manifestIndex = manifest.tabs.findIndex((t) => t.id === mt.id)
      const previousId = manifest.tabs
        .slice(0, manifestIndex)
        .reverse()
        .find((t) => library.tabs.some((x) => x.id === t.id))?.id
      const insertAt = previousId ? library.tabs.findIndex((x) => x.id === previousId) + 1 : library.tabs.length
      library.tabs.splice(insertAt, 0, created)
      continue
    }
    for (const trackId of members) {
      if (!tab.trackIds.includes(trackId) && !tab.removedBuiltin.includes(trackId)) tab.trackIds.push(trackId)
    }
  }

  const usedSlots = new Set(library.sfxPads.map((p) => p.slot).filter((s): s is number => s !== null))
  const existingPads = new Set(library.sfxPads.map((p) => p.id))
  for (const mp of manifest.sfxPads) {
    if (existingPads.has(mp.id) || !shippedTrackIds.has(mp.trackId)) continue
    const slot = mp.slot !== null && !usedSlots.has(mp.slot) ? mp.slot : null
    if (slot !== null) usedSlots.add(slot)
    library.sfxPads.push({ id: mp.id, label: displayName(mp.label), trackId: mp.trackId, category: mp.category, volume: 1, slot, hidden: false, repeat: 1, repeatGapSec: 0, favorite: false })
  }

  library.packVersion = manifest.version
  return true
}

/** Restores a built-in tab to its shipped state while keeping tracks the user added to it. */
export function resetTabFromManifest(library: Library, manifest: Manifest, tabId: string): boolean {
  const mt = manifest.tabs.find((t) => t.id === tabId)
  const tab = library.tabs.find((t) => t.id === tabId)
  if (!mt || !tab) return false
  const members = builtinMembers(manifest, tabId)
  const userAdded = tab.trackIds.filter((id) => !id.startsWith('builtin.'))
  tab.name = displayName(mt.name)
  tab.icon = mt.icon
  tab.color = mt.color
  tab.mode = mt.mode
  tab.crossfadeMs = null
  tab.hidden = false
  tab.removedBuiltin = []
  tab.trackIds = [...members, ...userAdded]
  tab.ambienceIds = mt.ambience.filter((id) => members.includes(id))
  for (const track of library.tracks) {
    if (members.includes(track.id)) track.hidden = false
  }
  return true
}
