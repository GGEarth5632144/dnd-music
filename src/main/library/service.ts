import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import {
  LIBRARY_SCHEMA_VERSION,
  LibrarySchema,
  MAX_LIST_AMBIENCE,
  type BoardGroup,
  type BoardKind,
  type Library,
  type LibraryView,
  type PackCredit,
  type PlaybackMode,
  type RandomSfx,
  type Scene,
  type SceneMusicMode,
  type SceneThen,
  type SfxCategory,
  type SfxPad,
  type Tab,
  type Track
} from '@shared/types'
import { AppError } from '../errors'
import { JsonFile, type LoadIssue } from '../json-file'
import { logger } from '../logger'
import { migrateLibrary, salvageLibrary } from '../migrate'
import type { AppPaths } from '../paths'
import { applyManifest, loadManifest, resetTabFromManifest, type Manifest } from './manifest'
import { addToCategoryGroup, exclusiveGroups, leaveOtherGroups, pruneGroups, seedGroups } from './groups'
import { emptyScene, sanitizeScene, seedStarterScenes } from './scenes'

/**
 * Deletes a file, retrying for a few seconds because Windows refuses to delete a file
 * that a just-killed ffmpeg process (or an antivirus scan) still holds open.
 */
function deleteFileWithRetry(path: string, attempt = 0): void {
  try {
    unlinkSync(path)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return
    if (attempt < 6 && (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES')) {
      setTimeout(() => deleteFileWithRetry(path, attempt + 1), 500 * (attempt + 1))
      return
    }
    logger.warn(`Could not delete ${path}`, error)
  }
}

export interface TabPatch {
  name?: string
  icon?: string
  color?: string
  mode?: PlaybackMode
  crossfadeMs?: number | null
  ambienceIds?: string[]
}

export interface ScenePatch {
  name?: string
  icon?: string
  musicMode?: SceneMusicMode
  queue?: string[]
  then?: SceneThen
  tabId?: string | null
  keepAmbience?: boolean
  ambienceIds?: string[]
  randomSfx?: RandomSfx
  volumes?: { music: number; ambience: number } | null
  hotkey?: string
}

/** Folder (inside the library) holding the scenes' background pictures. */
export const SCENE_IMAGES_DIR = 'scene-images'

/** In-memory library (tracks, tabs, SFX pads) persisted to library.json. Emits 'changed' after every mutation. */
export class LibraryService extends EventEmitter<{ changed: [] }> {
  private data: Library
  private readonly file: JsonFile<typeof LibrarySchema>
  private readonly manifest: Manifest | null
  private frozen = false
  readonly loadIssue: LoadIssue | null

  constructor(private readonly paths: AppPaths) {
    super()
    mkdirSync(paths.filesDir, { recursive: true })
    this.file = new JsonFile(
      paths.libraryFile,
      LibrarySchema,
      () => ({
        schemaVersion: LIBRARY_SCHEMA_VERSION,
        packVersion: 0,
        tracks: [],
        tabs: [],
        sfxPads: [],
        scenes: [],
        scenesSeeded: false,
        groups: [],
        groupsSeeded: false
      }),
      { migrate: migrateLibrary, salvage: salvageLibrary }
    )
    this.data = this.file.load()
    this.loadIssue = this.file.issue
    this.manifest = loadManifest(paths.defaultLibrary)
    let dirty = false
    // A migrated or salvaged file is written back in the current format right away (the original was copied).
    if (this.loadIssue) dirty = true
    const padsBefore = new Set(this.data.sfxPads.map((p) => p.id))
    if (this.manifest && applyManifest(this.data, this.manifest)) {
      logger.info(`Default pack applied (version ${this.manifest.version})`)
      // Pads a pack update adds join their category's group, like imported ones.
      for (const pad of this.data.sfxPads) if (!padsBefore.has(pad.id)) addToCategoryGroup(this.data, pad)
      dirty = true
    }
    if (seedGroups(this.data)) dirty = true
    if (exclusiveGroups(this.data)) dirty = true
    // Starter scenes point at the default pack, so they are only added when the pack is there.
    if (this.manifest && seedStarterScenes(this.data)) dirty = true
    if (dirty) this.file.save(this.data)
  }

  view(): LibraryView {
    return { tracks: this.data.tracks, tabs: this.data.tabs, sfxPads: this.data.sfxPads, scenes: this.data.scenes, groups: this.data.groups }
  }

  /** A deep copy of everything in library.json (for export and import). */
  snapshotData(): Library {
    return structuredClone(this.data)
  }

  credits(): PackCredit[] {
    return (this.manifest?.tracks ?? []).map((t) => ({
      title: t.title,
      author: t.author,
      license: t.license,
      sourceUrl: t.sourceUrl
    }))
  }

  flush(): void {
    if (!this.frozen) this.file.flush()
  }

  /**
   * Writes library.json now and stops all further writes. Used right before the library folder is copied
   * elsewhere, so nothing written afterwards can land in the old folder or be lost from the new one.
   */
  freeze(): void {
    if (this.frozen) return
    this.file.save(this.data)
    this.frozen = true
  }

  unfreeze(): void {
    this.frozen = false
  }

  // ---------- lookups ----------

  getTrack(id: string): Track {
    const track = this.data.tracks.find((t) => t.id === id)
    if (!track) throw new AppError('library.trackNotFound')
    return track
  }

  findTrack(id: string): Track | undefined {
    return this.data.tracks.find((t) => t.id === id)
  }

  getTab(id: string): Tab {
    const tab = this.data.tabs.find((t) => t.id === id)
    if (!tab) throw new AppError('tabs.notFound')
    return tab
  }

  getPad(id: string): SfxPad {
    const pad = this.data.sfxPads.find((p) => p.id === id)
    if (!pad) throw new AppError('sfx.notFound')
    return pad
  }

  getScene(id: string): Scene {
    const scene = this.data.scenes.find((s) => s.id === id)
    if (!scene) throw new AppError('scenes.notFound')
    return scene
  }

  padForSlot(slot: number): SfxPad | undefined {
    return this.data.sfxPads.find((p) => p.slot === slot && !p.hidden)
  }

  findByHash(hash: string): Track | undefined {
    return this.data.tracks.find((t) => t.hash === hash)
  }

  trackPath(track: Track): string {
    return track.source === 'builtin' ? join(this.paths.defaultLibrary, track.file) : join(this.paths.filesDir, track.file)
  }

  /** Music tracks of a tab that can be played, in display order. */
  playableMusic(tabId: string): Track[] {
    const tab = this.getTab(tabId)
    return tab.trackIds
      .map((id) => this.findTrack(id))
      .filter((t): t is Track => !!t && t.kind === 'music' && !t.hidden)
  }

  // ---------- tracks ----------

  addTrack(track: Track): void {
    this.data.tracks.push(track)
    this.changed()
  }

  updateTrack(id: string, patch: { title?: string; tags?: string[]; volume?: number; favorite?: boolean }): void {
    const track = this.getTrack(id)
    if (patch.favorite !== undefined) track.favorite = patch.favorite
    if (patch.title !== undefined) track.title = patch.title
    if (patch.tags !== undefined) track.tags = [...new Set(patch.tags)]
    if (patch.volume !== undefined) track.volume = patch.volume
    this.changed()
  }

  setTrackHidden(id: string, hidden: boolean): void {
    this.getTrack(id).hidden = hidden
    this.changed()
  }

  /** User files are deleted from disk; built-in files are read-only, so they are hidden instead. */
  deleteTrack(id: string): void {
    const track = this.getTrack(id)
    if (track.source === 'builtin') {
      track.hidden = true
      this.changed()
      return
    }
    this.data.tracks = this.data.tracks.filter((t) => t.id !== id)
    this.data.sfxPads = this.data.sfxPads.filter((p) => p.trackId !== id)
    // sanitizeScenes below also drops random effects whose pad went with the track.
    for (const tab of this.data.tabs) {
      tab.trackIds = tab.trackIds.filter((t) => t !== id)
      tab.ambienceIds = tab.ambienceIds.filter((t) => t !== id)
    }
    this.sanitizeScenes()
    pruneGroups(this.data)
    deleteFileWithRetry(this.trackPath(track))
    this.changed()
  }

  // ---------- tabs ----------

  createTab(name: string, icon: string, color: string): Tab {
    const tab: Tab = {
      id: randomUUID(),
      name,
      icon,
      color,
      source: 'user',
      hidden: false,
      mode: 'shuffle',
      crossfadeMs: null,
      trackIds: [],
      ambienceIds: [],
      removedBuiltin: [],
      createdAt: Date.now()
    }
    this.data.tabs.push(tab)
    this.changed()
    return tab
  }

  updateTab(id: string, patch: TabPatch): void {
    const tab = this.getTab(id)
    if (patch.name !== undefined) tab.name = patch.name
    if (patch.icon !== undefined) tab.icon = patch.icon
    if (patch.color !== undefined) tab.color = patch.color
    if (patch.mode !== undefined) tab.mode = patch.mode
    if (patch.crossfadeMs !== undefined) tab.crossfadeMs = patch.crossfadeMs
    if (patch.ambienceIds !== undefined) {
      // Any loop can be a playlist's default ambience, not only loops filed in that playlist.
      const valid = patch.ambienceIds.filter((tid) => this.findTrack(tid)?.kind === 'ambience')
      tab.ambienceIds = [...new Set(valid)].slice(0, MAX_LIST_AMBIENCE)
    }
    this.changed()
  }

  reorderTabs(ids: string[]): void {
    const byId = new Map(this.data.tabs.map((t) => [t.id, t]))
    const ordered = ids.map((id) => byId.get(id)).filter((t): t is Tab => !!t)
    const rest = this.data.tabs.filter((t) => !ids.includes(t.id))
    this.data.tabs = [...new Set([...ordered, ...rest])]
    this.changed()
  }

  setTabHidden(id: string, hidden: boolean): void {
    this.getTab(id).hidden = hidden
    this.changed()
  }

  deleteTab(id: string): void {
    const tab = this.getTab(id)
    if (tab.source === 'builtin') throw new AppError('tabs.builtinDelete')
    this.data.tabs = this.data.tabs.filter((t) => t.id !== id)
    this.sanitizeScenes()
    this.changed()
  }

  resetTab(id: string): void {
    const tab = this.getTab(id)
    if (tab.source !== 'builtin' || !this.manifest) throw new AppError('tabs.notBuiltin')
    resetTabFromManifest(this.data, this.manifest, id)
    this.changed()
  }

  addTracksToTab(tabId: string, trackIds: string[]): void {
    const tab = this.getTab(tabId)
    for (const trackId of trackIds) {
      const track = this.findTrack(trackId)
      if (!track || track.kind === 'sfx') continue
      if (!tab.trackIds.includes(trackId)) tab.trackIds.push(trackId)
      tab.removedBuiltin = tab.removedBuiltin.filter((t) => t !== trackId)
    }
    this.changed()
  }

  removeTrackFromTab(tabId: string, trackId: string): void {
    this.detach(this.getTab(tabId), trackId)
    this.changed()
  }

  /**
   * Puts tracks into `toTabId`. "copy" keeps them where they are as well; "move" takes them out of
   * `fromTabId`, or out of every other tab when no source tab is given (e.g. from the Library page).
   * SFX tracks are skipped because they live on the SFX board, not in tabs.
   */
  moveTracks(trackIds: string[], fromTabId: string | null, toTabId: string, mode: 'move' | 'copy'): void {
    const target = this.getTab(toTabId)
    const ids = trackIds.filter((id) => {
      const track = this.findTrack(id)
      return !!track && track.kind !== 'sfx'
    })
    for (const id of ids) {
      if (!target.trackIds.includes(id)) target.trackIds.push(id)
      target.removedBuiltin = target.removedBuiltin.filter((t) => t !== id)
    }
    if (mode === 'move') {
      const sources = fromTabId ? [this.getTab(fromTabId)] : this.data.tabs
      for (const tab of sources) {
        if (tab.id === target.id) continue
        for (const id of ids) if (tab.trackIds.includes(id)) this.detach(tab, id)
      }
    }
    this.changed()
  }

  /** Adds and removes tags on many tracks at once. */
  tagTracks(trackIds: string[], add: string[], remove: string[]): void {
    const removeSet = new Set(remove.map((t) => t.toLowerCase()))
    for (const id of trackIds) {
      const track = this.findTrack(id)
      if (!track) continue
      track.tags = [...new Set([...track.tags.filter((t) => !removeSet.has(t.toLowerCase())), ...add])].slice(0, 20)
    }
    this.changed()
  }

  private detach(tab: Tab, trackId: string): void {
    tab.trackIds = tab.trackIds.filter((t) => t !== trackId)
    tab.ambienceIds = tab.ambienceIds.filter((t) => t !== trackId)
    if (tab.source === 'builtin' && trackId.startsWith('builtin.') && !tab.removedBuiltin.includes(trackId)) {
      tab.removedBuiltin.push(trackId)
    }
  }

  // ---------- SFX pads ----------

  createPad(trackId: string, label: string, category: SfxCategory): SfxPad {
    const used = new Set(this.data.sfxPads.map((p) => p.slot))
    let slot: number | null = null
    for (let s = 1; s <= 9; s++) {
      if (!used.has(s)) {
        slot = s
        break
      }
    }
    const pad: SfxPad = { id: randomUUID(), label, trackId, category, volume: 1, slot, hidden: false, repeat: 1, repeatGapSec: 0, favorite: false }
    this.data.sfxPads.push(pad)
    addToCategoryGroup(this.data, pad)
    this.changed()
    return pad
  }

  updatePad(
    id: string,
    patch: { label?: string; category?: SfxCategory; volume?: number; slot?: number | null; repeat?: number; repeatGapSec?: number; favorite?: boolean }
  ): SfxPad {
    const pad = this.getPad(id)
    if (patch.favorite !== undefined) pad.favorite = patch.favorite
    if (patch.repeat !== undefined) pad.repeat = patch.repeat
    if (patch.repeatGapSec !== undefined) pad.repeatGapSec = patch.repeatGapSec
    if (patch.label !== undefined) pad.label = patch.label
    if (patch.category !== undefined) pad.category = patch.category
    if (patch.volume !== undefined) pad.volume = patch.volume
    if (patch.slot !== undefined) {
      if (patch.slot !== null) {
        for (const other of this.data.sfxPads) if (other.slot === patch.slot) other.slot = null
      }
      pad.slot = patch.slot
    }
    this.changed()
    return pad
  }

  /** Built-in pads are hidden (so pack updates do not bring them back); user pads are removed. */
  deletePad(id: string): void {
    const pad = this.getPad(id)
    if (pad.id.startsWith('builtin.')) {
      pad.hidden = true
      pad.slot = null
    } else {
      this.data.sfxPads = this.data.sfxPads.filter((p) => p.id !== id)
      this.sanitizeScenes()
      pruneGroups(this.data)
    }
    this.changed()
  }

  // ---------- SFX / ambience groups ----------

  getGroup(id: string): BoardGroup {
    const group = this.data.groups.find((g) => g.id === id)
    if (!group) throw new AppError('library.groupNotFound')
    return group
  }

  private validItems(kind: BoardKind, ids: string[]): string[] {
    const ok = (id: string): boolean =>
      kind === 'sfx' ? this.data.sfxPads.some((p) => p.id === id) : this.findTrack(id)?.kind === 'ambience'
    return [...new Set(ids)].filter(ok)
  }

  /** Sounds given here leave the group they were in: a sound is in one group at a time. */
  createGroup(kind: BoardKind, name: string, itemIds: string[] = []): BoardGroup {
    const group: BoardGroup = { id: randomUUID(), kind, name, itemIds: this.validItems(kind, itemIds) }
    leaveOtherGroups(this.data, kind, group.id, group.itemIds)
    this.data.groups.push(group)
    this.changed()
    return group
  }

  renameGroup(id: string, name: string): void {
    this.getGroup(id).name = name
    this.changed()
  }

  /** The sounds stay in the library (and under "All"); only the group goes. */
  deleteGroup(id: string): void {
    this.getGroup(id)
    this.data.groups = this.data.groups.filter((g) => g.id !== id)
    this.changed()
  }

  reorderGroups(kind: BoardKind, ids: string[]): void {
    const mine = this.data.groups.filter((g) => g.kind === kind)
    const others = this.data.groups.filter((g) => g.kind !== kind)
    const ordered = ids.map((id) => mine.find((g) => g.id === id)).filter((g): g is BoardGroup => !!g)
    this.data.groups = [...others, ...ordered, ...mine.filter((g) => !ids.includes(g.id))]
    this.changed()
  }

  /** Added sounds move here from whatever group they were in. */
  setGroupItems(id: string, add: string[], remove: string[]): void {
    const group = this.getGroup(id)
    const removing = new Set(remove)
    const adding = this.validItems(group.kind, add)
    leaveOtherGroups(this.data, group.kind, group.id, adding)
    const fresh = this.getGroup(id)
    fresh.itemIds = [...new Set([...fresh.itemIds.filter((x) => !removing.has(x)), ...adding])]
    this.changed()
  }

  // ---------- scenes ----------

  createScene(name: string, patch: ScenePatch): Scene {
    const scene = emptyScene(randomUUID(), name, Date.now())
    this.data.scenes.push(scene)
    return this.updateScene(scene.id, patch)
  }

  updateScene(id: string, patch: ScenePatch): Scene {
    const index = this.data.scenes.findIndex((s) => s.id === id)
    const current = this.data.scenes[index]
    if (!current) throw new AppError('scenes.notFound')
    const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as ScenePatch
    const next = sanitizeScene({ ...current, ...defined }, this.data)
    if (next.hotkey) {
      // One key, one scene: taking a key from another scene clears it there (like SFX quick slots).
      for (const other of this.data.scenes) {
        if (other.id !== id && other.hotkey.toLowerCase() === next.hotkey.toLowerCase()) other.hotkey = ''
      }
    }
    this.data.scenes[index] = next
    this.changed()
    return next
  }

  deleteScene(id: string): void {
    const scene = this.getScene(id)
    this.data.scenes = this.data.scenes.filter((s) => s.id !== id)
    this.deleteSceneImage(scene.image)
    this.changed()
  }

  sceneImagesDir(): string {
    return join(this.paths.libraryRoot, SCENE_IMAGES_DIR)
  }

  /** Full path of a scene's picture, or null when it has none (or the file is gone). */
  sceneImagePath(scene: Scene): string | null {
    if (!scene.image || !/^[\w.-]+$/.test(scene.image)) return null
    const path = join(this.sceneImagesDir(), scene.image)
    return existsSync(path) ? path : null
  }

  /** Points the scene at a picture already written into the scene-images folder (null removes it). */
  setSceneImage(id: string, fileName: string | null): Scene {
    const scene = this.getScene(id)
    const old = scene.image
    scene.image = fileName
    if (old && old !== fileName) this.deleteSceneImage(old)
    this.changed()
    return scene
  }

  private deleteSceneImage(fileName: string | null): void {
    if (!fileName || !/^[\w.-]+$/.test(fileName)) return
    if (this.data.scenes.some((s) => s.image === fileName)) return
    deleteFileWithRetry(join(this.sceneImagesDir(), fileName))
  }

  reorderScenes(ids: string[]): void {
    const byId = new Map(this.data.scenes.map((s) => [s.id, s]))
    const ordered = ids.map((id) => byId.get(id)).filter((s): s is Scene => !!s)
    const rest = this.data.scenes.filter((s) => !ids.includes(s.id))
    this.data.scenes = [...new Set([...ordered, ...rest])]
    this.changed()
  }

  private sanitizeScenes(): void {
    this.data.scenes = this.data.scenes.map((scene) => sanitizeScene(scene, this.data))
  }

  private changed(): void {
    if (!this.frozen) this.file.scheduleSave(() => this.data)
    this.emit('changed')
  }
}
