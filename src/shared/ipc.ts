import { z } from 'zod'
import {
  AcceleratorSchema,
  AppearanceSchema,
  BUSES,
  HotkeysSchema,
  LANGUAGES,
  LayoutSchema,
  MAX_LIST_AMBIENCE,
  MAX_PAD_REPEAT,
  BOARD_KINDS,
  MAX_RANDOM_SFX,
  MAX_SCENE_SONGS,
  PlaybackSettingsSchema,
  PLAYBACK_MODES,
  QUICK_SLOTS,
  REPEAT_MODES,
  SCENE_MUSIC_MODES,
  SCENE_THEN,
  SceneVolumesSchema,
  SFX_CATEGORIES,
  TRACK_KINDS,
  type AppState,
  type BackupInfo,
  type BoardGroup,
  type BotInfo,
  type ImportResult,
  type LibraryLocation,
  type LibraryMoveProgress,
  type LibraryView,
  type PackCredit,
  type ScanResult,
  type Scene,
  type Settings,
  type SfxPad,
  type StartupUpdateResult,
  type Tab
} from './types'

const id = z.string().min(1).max(100)
const name = z.string().trim().min(1).max(60)

const sceneFields = {
  icon: z.string().max(30).optional(),
  musicMode: z.enum(SCENE_MUSIC_MODES).optional(),
  queue: z.array(id).max(MAX_SCENE_SONGS).optional(),
  then: z.enum(SCENE_THEN).optional(),
  tabId: id.nullable().optional(),
  keepAmbience: z.boolean().optional(),
  ambienceIds: z.array(id).max(MAX_LIST_AMBIENCE).optional(),
  randomSfx: z
    .object({
      padIds: z.array(id).max(MAX_RANDOM_SFX),
      minSec: z.number().int().min(5).max(600),
      maxSec: z.number().int().min(5).max(600)
    })
    .optional(),
  volumes: SceneVolumesSchema.nullable().optional(),
  hotkey: AcceleratorSchema.optional()
}

/** Input schema for every invoke channel. The main process validates every call against these. */
export const ipcSchemas = {
  'app.getState': z.undefined(),
  'app.openExternal': z.object({ url: z.url() }),
  'app.openFolder': z.object({ which: z.enum(['library', 'logs']) }),
  'app.setWindowMode': z.object({ alwaysOnTop: z.boolean().optional() }),
  'app.installUpdate': z.undefined(),
  'update.startupCheck': z.undefined(),
  'update.download': z.undefined(),
  'app.getCredits': z.undefined(),

  'setup.validateToken': z.object({ token: z.string().trim().min(50).max(120) }),
  'setup.saveToken': z.object({ token: z.string().trim().min(50).max(120) }),
  'setup.clearToken': z.undefined(),
  'setup.getInviteUrl': z.undefined(),
  'setup.testSound': z.undefined(),

  'voice.joinMine': z.undefined(),
  'voice.join': z.object({ guildId: id, channelId: id }),
  'voice.leave': z.undefined(),

  'library.get': z.undefined(),
  'library.pickPaths': z.object({ mode: z.enum(['files', 'folder']) }),
  'library.import': z.object({
    paths: z.array(z.string().min(1)).min(1).max(2000),
    kind: z.enum(TRACK_KINDS),
    tabId: id.nullable(),
    sfxCategory: z.enum(SFX_CATEGORIES).optional()
  }),
  'library.scan': z.object({ paths: z.array(z.string().min(1)).min(1).max(2000), fallbackTabId: id.nullable().optional() }),
  'library.importReviewed': z.object({
    items: z
      .array(
        z.object({
          path: z.string().min(1),
          hash: z.string().regex(/^[a-f0-9]{64}$/),
          title: z.string().trim().min(1).max(200),
          kind: z.enum(TRACK_KINDS),
          tab: z.discriminatedUnion('type', [
            z.object({ type: z.literal('existing'), tabId: id }),
            z.object({ type: z.literal('new'), name }),
            z.object({ type: z.literal('none') })
          ]),
          tags: z.array(z.string().trim().min(1).max(40)).max(20),
          sfxCategory: z.enum(SFX_CATEGORIES).optional()
        })
      )
      .min(1)
      .max(2000)
  }),
  'library.cancelImport': z.undefined(),
  'library.updateTrack': z.object({
    id,
    title: z.string().trim().min(1).max(200).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    volume: z.number().min(0).max(2).optional(),
    favorite: z.boolean().optional()
  }),
  'library.deleteTrack': z.object({ id }),
  'library.setTrackHidden': z.object({ id, hidden: z.boolean() }),

  'tabs.create': z.object({ name, icon: z.string().max(30), color: z.string().max(20) }),
  'tabs.update': z.object({
    id,
    name: name.optional(),
    icon: z.string().max(30).optional(),
    color: z.string().max(20).optional(),
    mode: z.enum(PLAYBACK_MODES).optional(),
    crossfadeMs: z.number().int().min(0).max(15000).nullable().optional(),
    ambienceIds: z.array(id).max(MAX_LIST_AMBIENCE).optional()
  }),
  'tabs.reorder': z.object({ ids: z.array(id) }),
  'tabs.setHidden': z.object({ id, hidden: z.boolean() }),
  'tabs.delete': z.object({ id }),
  'tabs.reset': z.object({ id }),
  'tabs.addTracks': z.object({ tabId: id, trackIds: z.array(id).min(1) }),
  'tabs.removeTrack': z.object({ tabId: id, trackId: id }),
  'tabs.moveTracks': z.object({
    trackIds: z.array(id).min(1).max(5000),
    fromTabId: id.nullable(),
    toTabId: id,
    mode: z.enum(['move', 'copy'])
  }),
  'library.tagTracks': z.object({
    trackIds: z.array(id).min(1).max(5000),
    add: z.array(z.string().trim().min(1).max(40)).max(20),
    remove: z.array(z.string().trim().min(1).max(40)).max(20)
  }),

  'sfx.updatePad': z.object({
    id,
    label: name.optional(),
    category: z.enum(SFX_CATEGORIES).optional(),
    volume: z.number().min(0).max(2).optional(),
    slot: z.number().int().min(1).max(QUICK_SLOTS).nullable().optional(),
    repeat: z.number().int().min(0).max(MAX_PAD_REPEAT).optional(),
    repeatGapSec: z.number().min(0).max(600).optional(),
    favorite: z.boolean().optional()
  }),
  'sfx.deletePad': z.object({ id }),

  'groups.create': z.object({ kind: z.enum(BOARD_KINDS), name: z.string().trim().min(1).max(60), itemIds: z.array(id).max(5000).optional() }),
  'groups.rename': z.object({ id, name: z.string().trim().min(1).max(60) }),
  'groups.delete': z.object({ id }),
  'groups.reorder': z.object({ kind: z.enum(BOARD_KINDS), ids: z.array(id) }),
  'groups.setItems': z.object({ id, add: z.array(id).max(5000), remove: z.array(id).max(5000) }),

  'scenes.create': z.object({ name, ...sceneFields }),
  'scenes.update': z.object({ id, name: name.optional(), ...sceneFields }),
  'scenes.delete': z.object({ id }),
  'scenes.reorder': z.object({ ids: z.array(id) }),
  'scenes.pickImage': z.object({ id }),
  'scenes.clearImage': z.object({ id }),

  'playback.playTrack': z.object({ trackId: id, tabId: id.nullable() }),
  'playback.playTab': z.object({ tabId: id }),
  'playback.playScene': z.object({ sceneId: id }),
  'playback.next': z.undefined(),
  'playback.seek': z.object({ positionMs: z.number().finite().min(0) }),
  'playback.addToQueue': z.object({ trackId: id }),
  'playback.removeFromQueue': z.object({ index: z.number().int().min(0) }),
  'playback.clearQueue': z.undefined(),
  'playback.moveInQueue': z.object({ from: z.number().int().min(0), to: z.number().int().min(0) }),
  'playback.moveUpcoming': z.object({ from: z.number().int().min(0), to: z.number().int().min(0) }),
  'playback.removeUpcoming': z.object({ index: z.number().int().min(0) }),
  'playback.setRepeat': z.object({ mode: z.enum(REPEAT_MODES) }),
  'playback.playOnRepeat': z.object({ trackId: id, tabId: id.nullable() }),
  'playback.stopSfx': z.object({ padId: id }),
  'playback.stop': z.undefined(),
  'playback.pause': z.undefined(),
  'playback.resume': z.undefined(),
  'playback.panic': z.undefined(),
  'playback.toggleAmbience': z.object({ trackId: id }),
  'playback.triggerSfx': z.object({ padId: id }),
  'playback.setVolume': z.object({ bus: z.enum(BUSES), value: z.number().min(0).max(1) }),

  'settings.get': z.undefined(),
  'settings.update': z.object({
    language: z.enum(LANGUAGES).nullable().optional(),
    crossfadeMs: z.number().int().min(0).max(15000).optional(),
    autoLeaveMinutes: z.number().int().min(0).max(120).optional(),
    dmRoleIds: z.array(id).max(50).optional(),
    globalHotkeys: z.boolean().optional(),
    launchAtLogin: z.boolean().optional(),
    previewDeviceId: z.string().max(200).optional(),
    appearance: AppearanceSchema.optional(),
    layout: LayoutSchema.optional(),
    playback: PlaybackSettingsSchema.optional(),
    hotkeys: HotkeysSchema.optional()
  }),

  'library.location': z.undefined(),
  'library.pickNewLocation': z.undefined(),
  'library.moveTo': z.object({ path: z.string().min(3).max(500) }),
  'library.resetLocation': z.undefined(),

  'backups.list': z.undefined(),
  'backups.create': z.undefined(),
  'backups.restore': z.object({ id: z.string().regex(/^[\w-]{1,120}$/) }),
  'data.export': z.object({ includeAudio: z.boolean() }),
  'data.import': z.undefined()
} as const

export type IpcChannel = keyof typeof ipcSchemas
export type IpcInput<C extends IpcChannel> = z.input<(typeof ipcSchemas)[C]>
export type IpcParsed<C extends IpcChannel> = z.output<(typeof ipcSchemas)[C]>

export interface IpcOutputs {
  'app.getState': AppState
  'app.openExternal': void
  'app.openFolder': void
  'app.setWindowMode': void
  'app.installUpdate': void
  'update.startupCheck': StartupUpdateResult
  'update.download': void
  'app.getCredits': PackCredit[]
  'setup.validateToken': BotInfo
  'setup.saveToken': BotInfo
  'setup.clearToken': void
  'setup.getInviteUrl': string
  'setup.testSound': void
  'voice.joinMine': void
  'voice.join': void
  'voice.leave': void
  'library.get': LibraryView
  'library.pickPaths': string[]
  'library.import': ImportResult
  'library.scan': ScanResult
  'library.importReviewed': ImportResult
  'library.cancelImport': void
  'library.updateTrack': void
  'library.deleteTrack': void
  'library.setTrackHidden': void
  'tabs.create': Tab
  'tabs.update': void
  'tabs.reorder': void
  'tabs.setHidden': void
  'tabs.delete': void
  'tabs.reset': void
  'tabs.addTracks': void
  'tabs.removeTrack': void
  'tabs.moveTracks': void
  'library.tagTracks': void
  'sfx.updatePad': SfxPad
  'sfx.deletePad': void
  'groups.create': BoardGroup
  'groups.rename': void
  'groups.delete': void
  'groups.reorder': void
  'groups.setItems': void
  'scenes.create': Scene
  'scenes.update': Scene
  'scenes.delete': void
  'scenes.reorder': void
  /** null when the DM cancelled the file picker. */
  'scenes.pickImage': Scene | null
  'scenes.clearImage': Scene
  'playback.playTrack': void
  'playback.playTab': void
  'playback.playScene': void
  'playback.next': void
  'playback.seek': void
  'playback.addToQueue': void
  'playback.removeFromQueue': void
  'playback.clearQueue': void
  'playback.moveInQueue': void
  'playback.moveUpcoming': void
  'playback.removeUpcoming': void
  'playback.setRepeat': void
  'playback.playOnRepeat': void
  'playback.stopSfx': void
  'playback.stop': void
  'playback.pause': void
  'playback.resume': void
  'playback.panic': void
  'playback.toggleAmbience': void
  'playback.triggerSfx': void
  'playback.setVolume': void
  'settings.get': Settings
  'settings.update': Settings
  'library.location': LibraryLocation
  /** Folder the DM picked (empty when cancelled) with its free space, before anything is moved. */
  'library.pickNewLocation': { path: string; freeBytes: number | null } | null
  /** Resolves when the copy is verified; the app then restarts on its own. */
  'library.moveTo': void
  'library.resetLocation': void
  'backups.list': BackupInfo[]
  'backups.create': BackupInfo
  /** Resolves once the files are back; the app then restarts on its own. */
  'backups.restore': void
  /** Path of the written file, or null when cancelled. */
  'data.export': string | null
  /** false when cancelled; otherwise the app restarts with the imported data. */
  'data.import': boolean
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; params?: Record<string, string | number> } }

/** Events pushed from main to renderer. */
export interface IpcEvents {
  state: AppState
  library: LibraryView
  toast: import('./types').Toast
  'import.progress': import('./types').ImportProgress
  hotkey: { action: 'sfx'; slot: number }
  /** Ask the UI to open the import review for these paths (tray menu "Add a music folder"). */
  'import.open': { paths: string[] }
  'library.moveProgress': LibraryMoveProgress
  'transfer.progress': import('./types').TransferProgress
}
export type IpcEventName = keyof IpcEvents
