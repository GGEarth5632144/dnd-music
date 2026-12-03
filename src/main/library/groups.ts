import { displayName, SFX_CATEGORIES, type BoardGroup, type Library, type SfxCategory, type SfxPad } from '@shared/types'

/** English names for the groups made from the old fixed SFX categories. */
const CATEGORY_NAMES: Record<SfxCategory, string> = {
  combat: 'Combat',
  magic: 'Magic',
  nature: 'Nature',
  town: 'Town',
  other: 'Other'
}

export function categoryGroupId(category: SfxCategory): string {
  return `group.sfx.${category}`
}

/**
 * Before 2.3 the SFX board was filtered by fixed categories and the ambience board by the playlists that held
 * each loop. The first time a library is opened by 2.3 those become editable groups, so the boards look the
 * same as before and the DM can then rename, reorder, add and remove groups.
 */
export function seedGroups(library: Library): boolean {
  if (library.groupsSeeded) return false
  const has = (id: string): boolean => library.groups.some((g) => g.id === id)
  for (const category of SFX_CATEGORIES) {
    const id = categoryGroupId(category)
    const itemIds = library.sfxPads.filter((p) => p.category === category).map((p) => p.id)
    if (itemIds.length > 0 && !has(id)) library.groups.push({ id, kind: 'sfx', name: CATEGORY_NAMES[category], itemIds })
  }
  const loops = new Set(library.tracks.filter((t) => t.kind === 'ambience').map((t) => t.id))
  for (const tab of library.tabs) {
    if (tab.hidden) continue
    const id = `group.amb.${tab.id}`
    const itemIds = [...new Set([...tab.trackIds, ...tab.ambienceIds])].filter((trackId) => loops.has(trackId))
    if (itemIds.length > 0 && !has(id)) library.groups.push({ id, kind: 'ambience', name: displayName(tab.name), itemIds })
  }
  library.groupsSeeded = true
  return true
}

/** A new pad (imported, or added by a pack update) joins the group of its guessed category, made if needed. */
export function addToCategoryGroup(library: Library, pad: SfxPad): void {
  if (!library.groupsSeeded) return
  const id = categoryGroupId(pad.category)
  let group = library.groups.find((g) => g.id === id)
  if (!group) {
    // "Other" is what "All" already shows; no need for a group of everything that did not fit elsewhere.
    if (pad.category === 'other') return
    group = { id, kind: 'sfx', name: CATEGORY_NAMES[pad.category], itemIds: [] }
    library.groups.push(group)
  }
  if (!group.itemIds.includes(pad.id)) group.itemIds.push(pad.id)
  leaveOtherGroups(library, 'sfx', id, [pad.id])
}

/**
 * Since 2.4 a sound is in at most one group of its board, like a song in a folder. A library from 2.3 could hold a
 * sound in several (a loop used by two playlists became part of both groups); it stays in the first one, in the
 * order the chips are shown. Returns whether anything changed.
 */
export function exclusiveGroups(library: Library): boolean {
  const seen = { sfx: new Set<string>(), ambience: new Set<string>() }
  let changed = false
  library.groups = library.groups.map((g): BoardGroup => {
    const taken = seen[g.kind]
    const itemIds = g.itemIds.filter((id) => !taken.has(id))
    for (const id of itemIds) taken.add(id)
    if (itemIds.length === g.itemIds.length) return g
    changed = true
    return { ...g, itemIds }
  })
  return changed
}

/** Takes sounds out of every group of `kind` except `keepId`, so they can join that one. */
export function leaveOtherGroups(library: Library, kind: BoardGroup['kind'], keepId: string, itemIds: string[]): void {
  const moving = new Set(itemIds)
  library.groups = library.groups.map((g): BoardGroup =>
    g.kind !== kind || g.id === keepId || !g.itemIds.some((id) => moving.has(id)) ? g : { ...g, itemIds: g.itemIds.filter((id) => !moving.has(id)) }
  )
}

/** Drops ids that no longer exist from every group (after a sound is deleted). */
export function pruneGroups(library: Library): void {
  const pads = new Set(library.sfxPads.map((p) => p.id))
  const loops = new Set(library.tracks.filter((t) => t.kind === 'ambience').map((t) => t.id))
  library.groups = library.groups.map((g): BoardGroup => {
    const exists = g.kind === 'sfx' ? pads : loops
    return g.itemIds.every((id) => exists.has(id)) ? g : { ...g, itemIds: g.itemIds.filter((id) => exists.has(id)) }
  })
}
