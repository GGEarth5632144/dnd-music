import { z } from 'zod'

export const TRACK_KINDS = ['music', 'ambience', 'sfx'] as const
export type TrackKind = (typeof TRACK_KINDS)[number]

export const PLAYBACK_MODES = ['shuffle', 'sequential', 'loop_one'] as const
export type PlaybackMode = (typeof PLAYBACK_MODES)[number]

export const SFX_CATEGORIES = ['combat', 'magic', 'nature', 'town', 'other'] as const
export type SfxCategory = (typeof SFX_CATEGORIES)[number]

export const BUSES = ['master', 'music', 'ambience', 'sfx'] as const
export type Bus = (typeof BUSES)[number]

export const LANGUAGES = ['en', 'th'] as const
export type Language = (typeof LANGUAGES)[number]

export const TAB_ICONS = [
  'castle',
  'store',
  'beer',
  'tree',
  'skull',
  'swords',
  'crown',
  'ghost',
  'tent',
  'music',
  'mountain',
  'waves',
  'flame',
  'moon',
  'shield',
  'map',
  'sparkles',
  'coins',
  'storm',
  'dice'
] as const
export type TabIcon = (typeof TAB_ICONS)[number]

export const TAB_COLORS = [
  '#c9a227',
  '#d97706',
  '#b45309',
  '#dc2626',
  '#be185d',
  '#9333ea',
  '#4f46e5',
  '#2563eb',
  '#0891b2',
  '#059669',
  '#65a30d',
  '#78716c'
] as const

/** Audio formats accepted on import. */
export const SUPPORTED_EXTENSIONS = ['.mp3', '.ogg', '.opus', '.wav', '.flac', '.m4a', '.aac'] as const
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024
/**
 * How many loops a scene or a playlist can start at once. Playing ambience has no limit since 2.3; this only
 * keeps a saved list sane.
 */
export const MAX_LIST_AMBIENCE = 50
export const MAX_SFX_LAYERS = 4
export const MAX_PAD_REPEAT = 50
export const QUICK_SLOTS = 9

/** Text that is either user-entered or a built-in pair of translations. */
export const LocalizedTextSchema = z.union([
  z.string().min(1).max(80),
  z.object({ th: z.string(), en: z.string() })
])
export type LocalizedText = z.infer<typeof LocalizedTextSchema>

export function resolveText(text: LocalizedText, lang: Language): string {
  return typeof text === 'string' ? text : text[lang]
}

/**
 * The name the app shows. Built-in names are English in every language (the DM renames them if they want
 * another), so the Thai half of a pair written by versions before 2.3 is no longer shown.
 */
export function displayName(text: LocalizedText): string {
  return typeof text === 'string' ? text : text.en
}

/** Electron accelerator such as "CommandOrControl+Alt+P"; empty = not bound. */
export const AcceleratorSchema = z
  .string()
  .max(60)
  .regex(/^$|^((CommandOrControl|Control|Alt|Shift|Super)\+)+([A-Z0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert|Delete|num[0-9])$/)

export const TrackSchema = z.object({
  id: z.string(),
  title: z.string().min(1).max(200),
  kind: z.enum(TRACK_KINDS),
  source: z.enum(['builtin', 'user']),
  /** Built-in: path relative to the default library folder. User: file name inside the library files folder. */
  file: z.string(),
  originalName: z.string().optional(),
  durationMs: z.number().int().nonnegative(),
  gainDb: z.number(),
  volume: z.number().min(0).max(2).default(1),
  tags: z.array(z.string().max(40)).default([]),
  license: z.string().optional(),
  author: z.string().optional(),
  sourceUrl: z.string().optional(),
  hash: z.string().optional(),
  hidden: z.boolean().default(false),
  /** Marked with the heart (swipe left on a row, or the row menu). */
  favorite: z.boolean().default(false),
  createdAt: z.number()
})
export type Track = z.infer<typeof TrackSchema>

export const TabSchema = z.object({
  id: z.string(),
  name: LocalizedTextSchema,
  icon: z.string(),
  color: z.string(),
  source: z.enum(['builtin', 'user']),
  hidden: z.boolean().default(false),
  mode: z.enum(PLAYBACK_MODES).default('shuffle'),
  /** null = use the global crossfade setting. */
  crossfadeMs: z.number().int().min(0).max(15000).nullable().default(null),
  /** Music and ambience tracks in this tab, in display order. */
  trackIds: z.array(z.string()).default([]),
  /** Ambience tracks that start automatically when the tab is played. */
  ambienceIds: z.array(z.string()).default([]),
  /** Built-in tracks the user removed from a built-in tab, so pack updates do not re-add them. */
  removedBuiltin: z.array(z.string()).default([]),
  createdAt: z.number()
})
export type Tab = z.infer<typeof TabSchema>

export const SfxPadSchema = z.object({
  id: z.string(),
  label: LocalizedTextSchema,
  trackId: z.string(),
  category: z.enum(SFX_CATEGORIES).default('other'),
  volume: z.number().min(0).max(2).default(1),
  /** Quick slot 1-9 for number-key and global hotkeys. */
  slot: z.number().int().min(1).max(QUICK_SLOTS).nullable().default(null),
  hidden: z.boolean().default(false),
  /** How many times one press plays it: 1 = once, 0 = again and again until it is pressed (or stopped) again. */
  repeat: z.number().int().min(0).max(MAX_PAD_REPEAT).default(1),
  /** Silence between repeats, in seconds. */
  repeatGapSec: z.number().min(0).max(600).default(0),
  /** Shown under the board's "Favorites" chip as well as in its group (2.4+). */
  favorite: z.boolean().default(false)
})
export type SfxPad = z.infer<typeof SfxPadSchema>

/**
 * A group of SFX pads or ambience loops, shown as a chip above the board (like a playlist tab for songs).
 * `itemIds` are pad ids for SFX and track ids for ambience; one sound can be in several groups.
 */
export const BOARD_KINDS = ['sfx', 'ambience'] as const
export type BoardKind = (typeof BOARD_KINDS)[number]
export const BoardGroupSchema = z.object({
  id: z.string(),
  kind: z.enum(BOARD_KINDS),
  name: z.string().min(1).max(60),
  itemIds: z.array(z.string()).default([])
})
export type BoardGroup = z.infer<typeof BoardGroupSchema>

/** "set" = the scene sets the music (its own songs, then `then`); "keep" = whatever plays carries on. */
export const SCENE_MUSIC_MODES = ['set', 'keep'] as const
export type SceneMusicMode = (typeof SCENE_MUSIC_MODES)[number]

/**
 * What plays after the scene's own songs: the rest of a playlist (shuffled or in order), the scene's songs
 * again, or silence. With no songs of its own, "stop" turns the music off when the scene starts.
 */
export const SCENE_THEN = ['shuffle', 'sequential', 'repeat', 'stop'] as const
export type SceneThen = (typeof SCENE_THEN)[number]

export const MAX_SCENE_SONGS = 50
export const MAX_RANDOM_SFX = 6

export const SceneVolumesSchema = z.object({ music: z.number().min(0).max(1), ambience: z.number().min(0).max(1) })

/** Sound effects a scene plays by itself now and then (distant thunder, a wolf), at a random moment in the range. */
export const RandomSfxSchema = z.object({
  padIds: z.array(z.string()).max(MAX_RANDOM_SFX).default([]),
  minSec: z.number().int().min(5).max(600).default(20),
  maxSec: z.number().int().min(5).max(600).default(60)
})
export type RandomSfx = z.infer<typeof RandomSfxSchema>

/**
 * A saved mood the DM switches to in one click or one hotkey ("Tavern evening", "Roll initiative"):
 * its songs, the ambience loops around them, random effects and optionally the music/ambience balance.
 */
export const SceneSchema = z.object({
  id: z.string(),
  name: LocalizedTextSchema,
  icon: z.string().default('map'),
  /** Background picture: a file name inside the library's scene-images folder. */
  image: z.string().max(120).nullable().default(null),
  musicMode: z.enum(SCENE_MUSIC_MODES).default('set'),
  /** Songs played first, in this order (any music in the library). */
  queue: z.array(z.string()).max(MAX_SCENE_SONGS).default([]),
  then: z.enum(SCENE_THEN).default('shuffle'),
  /** Playlist used by then = shuffle | sequential. */
  tabId: z.string().nullable().default(null),
  /** true = ambience already playing carries on, e.g. a fight breaks out wherever the party stands. */
  keepAmbience: z.boolean().default(false),
  ambienceIds: z.array(z.string()).default([]),
  randomSfx: RandomSfxSchema.prefault({}),
  /** Levels the scene sets with the mixer's smooth ramp; null = leave the mixer as it is. */
  volumes: SceneVolumesSchema.nullable().default(null),
  hotkey: AcceleratorSchema.default(''),
  createdAt: z.number()
})
export type Scene = z.infer<typeof SceneSchema>

/** Version of library.json written by this build; older files are migrated on load (see main/migrate.ts). */
export const LIBRARY_SCHEMA_VERSION = 2

export const LibrarySchema = z.object({
  schemaVersion: z.literal(LIBRARY_SCHEMA_VERSION),
  packVersion: z.number().int().nonnegative().default(0),
  tracks: z.array(TrackSchema).default([]),
  tabs: z.array(TabSchema).default([]),
  sfxPads: z.array(SfxPadSchema).default([]),
  scenes: z.array(SceneSchema).default([]),
  /** Set once the starter scenes were added, so deleting them all does not bring them back. */
  scenesSeeded: z.boolean().default(false),
  groups: z.array(BoardGroupSchema).default([]),
  /** Set once the first groups were made from the SFX categories and the playlists' ambience (2.3). */
  groupsSeeded: z.boolean().default(false)
})
export type Library = z.infer<typeof LibrarySchema>

export const VolumesSchema = z.object({
  master: z.number().min(0).max(1).default(0.8),
  music: z.number().min(0).max(1).default(0.8),
  ambience: z.number().min(0).max(1).default(0.6),
  sfx: z.number().min(0).max(1).default(0.9)
})
export type Volumes = z.infer<typeof VolumesSchema>

// ---------- customization ----------

export const THEMES = ['dark', 'light', 'system'] as const
export type Theme = (typeof THEMES)[number]

/** Apple system colours; the renderer maps each to a dark and a light shade. */
export const ACCENTS = ['blue', 'indigo', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'teal', 'graphite'] as const
export type Accent = (typeof ACCENTS)[number]

export const RADII = ['square', 'small', 'medium', 'round'] as const
export const DENSITIES = ['compact', 'comfortable', 'spacious'] as const
export const ICON_WEIGHTS = ['light', 'regular', 'bold'] as const
export const SFX_PANEL_POSITIONS = ['right', 'left', 'bottom', 'hidden'] as const
export type SfxPanelPosition = (typeof SFX_PANEL_POSITIONS)[number]

export const AppearanceSchema = z.object({
  theme: z.enum(THEMES).default('dark'),
  accent: z.enum(ACCENTS).default('indigo'),
  /** Multiplies the root font size, which scales the whole interface. */
  scale: z.number().min(0.8).max(1.3).default(1),
  radius: z.enum(RADII).default('round'),
  density: z.enum(DENSITIES).default('comfortable'),
  iconWeight: z.enum(ICON_WEIGHTS).default('regular'),
  reduceMotion: z.boolean().default(false)
})
export type Appearance = z.infer<typeof AppearanceSchema>

export const LayoutSchema = z.object({
  sfxPanel: z.enum(SFX_PANEL_POSITIONS).default('right'),
  sfxColumns: z.number().int().min(2).max(6).default(3),
  showTabIcons: z.boolean().default(true),
  showTags: z.boolean().default(true),
  showMixer: z.boolean().default(true),
  showScenes: z.boolean().default(true),
  /** Panel sizes in percent of the window, set by dragging the dividers. */
  sfxSize: z.number().min(15).max(60).default(28),
  playerSize: z.number().min(8).max(45).default(12)
})
export type Layout = z.infer<typeof LayoutSchema>

/**
 * The repeat button, as in Spotify: "off" = the queue plays once and the music stops; "all" = the playlist starts
 * over; "one" = the current song plays again and again.
 */
export const REPEAT_MODES = ['off', 'all', 'one'] as const
export type RepeatMode = (typeof REPEAT_MODES)[number]

export const PlaybackSettingsSchema = z.object({
  /** Fade when pressing Stop. */
  stopFadeMs: z.number().int().min(0).max(10000).default(1500),
  /** Fade when an ambience loop starts or stops. */
  ambienceFadeMs: z.number().int().min(0).max(10000).default(2000),
  /** How many sound effects may overlap before the oldest is cut. */
  sfxPolyphony: z.number().int().min(1).max(8).default(4),
  /**
   * Pressing a pad that is still playing: "stop" stops it (like an ambience switch), "overlap" layers another
   * copy, "restart" plays it again from the start. A pad that is repeating always stops. Named sfxRetrigger
   * before 2.3; the new name moves everyone to "stop", which is what pressing a lit pad should do.
   */
  sfxPress: z.enum(['stop', 'overlap', 'restart']).default('stop'),
  /** Music and ambience are lowered by this many dB while a sound effect plays (0 = off). */
  duckDb: z.number().min(-24).max(0).default(0),
  /** The repeat button; kept between sessions like Spotify does. Before 2.4 playlists always started over. */
  repeat: z.enum(REPEAT_MODES).default('off')
})
export type PlaybackSettings = z.infer<typeof PlaybackSettingsSchema>

export const SFX_MODIFIERS = ['CommandOrControl+Alt', 'CommandOrControl+Shift', 'Alt+Shift'] as const

export const HotkeysSchema = z.object({
  pause: AcceleratorSchema.default('CommandOrControl+Alt+0'),
  panic: AcceleratorSchema.default('CommandOrControl+Alt+P'),
  next: AcceleratorSchema.default('CommandOrControl+Alt+N'),
  stop: AcceleratorSchema.default(''),
  /** Global SFX quick slots are this modifier plus 1-9. */
  sfxModifier: z.enum(SFX_MODIFIERS).default('CommandOrControl+Alt'),
  /** In-app keys (only while the window is focused). */
  numberKeys: z.boolean().default(true),
  spaceToPause: z.boolean().default(true)
})
export type Hotkeys = z.infer<typeof HotkeysSchema>
export const GLOBAL_HOTKEY_ACTIONS = ['pause', 'panic', 'next', 'stop'] as const
export type GlobalHotkeyAction = (typeof GLOBAL_HOTKEY_ACTIONS)[number]

export const SettingsSchema = z.object({
  schemaVersion: z.literal(1),
  /** null = not chosen yet, which means English (the app's main language). */
  language: z.enum(LANGUAGES).nullable().default(null),
  crossfadeMs: z.number().int().min(0).max(15000).default(3000),
  /** 0 disables auto-leave. */
  autoLeaveMinutes: z.number().int().min(0).max(120).default(5),
  dmRoleIds: z.array(z.string()).default([]),
  globalHotkeys: z.boolean().default(true),
  launchAtLogin: z.boolean().default(false),
  previewDeviceId: z.string().default('default'),
  volumes: VolumesSchema.default({ master: 0.8, music: 0.8, ambience: 0.6, sfx: 0.9 }),
  // `compact` (a small one-column window) was removed in 2.4; an old settings file still holding it loads fine.
  alwaysOnTop: z.boolean().default(false),
  appearance: AppearanceSchema.prefault({}),
  layout: LayoutSchema.prefault({}),
  playback: PlaybackSettingsSchema.prefault({}),
  hotkeys: HotkeysSchema.prefault({})
})
export type Settings = z.infer<typeof SettingsSchema>

/** Where the library lives and how big it is (Settings > Storage). */
export interface LibraryLocation {
  path: string
  isDefault: boolean
  sizeBytes: number
  fileCount: number
  freeBytes: number | null
}

/** A copy of library.json and settings.json kept in %APPDATA%\DND Music\Backups (Settings > Storage). */
export interface BackupInfo {
  id: string
  createdAt: number
  /** App version that made the copy. */
  appVersion: string
  /** update = first start of a new version; restore/import = taken just before replacing the data. */
  reason: 'update' | 'manual' | 'restore' | 'import'
  /** Number of songs, ambience and effects in the copied library (null when it had no library). */
  trackCount: number | null
  sceneCount: number | null
}

/** Result of export / import of a whole setup (.dndmusic zip). */
export interface TransferProgress {
  phase: 'pack' | 'unpack' | 'done' | 'error'
  done: number
  total: number
  errorCode?: string
}

export interface LibraryMoveProgress {
  phase: 'copy' | 'verify' | 'cleanup' | 'done' | 'error'
  done: number
  total: number
  bytesDone: number
  bytesTotal: number
  errorCode?: string
}

export interface BotInfo {
  id: string
  username: string
  avatarUrl: string | null
  applicationId: string
}

export interface VoiceChannelInfo {
  id: string
  name: string
  joinable: boolean
  speakable: boolean
}

export interface GuildInfo {
  id: string
  name: string
  iconUrl: string | null
  voiceChannels: VoiceChannelInfo[]
  roles: { id: string; name: string; color: string }[]
}

export type BotStatus = 'no-token' | 'connecting' | 'online' | 'error'
export type VoiceStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting'

export interface AppState {
  appVersion: string
  language: Language
  bot: {
    status: BotStatus
    info: BotInfo | null
    errorCode: string | null
    guilds: GuildInfo[]
    /** Where the bot owner currently sits in voice, if anywhere. */
    ownerVoice: { guildId: string; channelId: string } | null
  }
  voice: {
    status: VoiceStatus
    guildId: string | null
    guildName: string | null
    channelId: string | null
    channelName: string | null
  }
  playback: {
    paused: boolean
    activeTabId: string | null
    /** Last scene the DM switched to; cleared by Stop, Panic or picking a tab by hand. */
    activeSceneId: string | null
    music: { trackId: string; positionMs: number; durationMs: number } | null
    /** The next few songs in the queue (shown when the player is made taller); songs added to the queue come first. */
    upNext: string[]
    /** Songs added with "Add to queue", in order; they play before the rest of the playlist. */
    queued: string[]
    /** The repeat button. */
    repeat: RepeatMode
    /**
     * The rest of the playlist or scene after the current song, in the order it will play (a shuffle shows the
     * order it was shuffled into). Songs added by hand are in `queued` and play before these.
     */
    upcoming: string[]
    /** After `upcoming`, the playlist or scene starts over; false = the music stops there. */
    contextLoops: boolean
    ambience: string[]
    sfx: string[]
    /** Pads repeating right now (pressing one again stops it). */
    sfxRepeating: string[]
    volumes: Volumes
  }
  update: {
    status: 'none' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'error'
    version: string | null
    percent: number
  }
}

export interface StartupUpdateResult {
  /** "skipped" = offline or GitHub too slow; the app opens normally. */
  status: 'none' | 'available' | 'skipped'
  version: string | null
  notes: string
}

export interface LibraryView {
  tracks: Track[]
  tabs: Tab[]
  sfxPads: SfxPad[]
  scenes: Scene[]
  groups: BoardGroup[]
}

export interface ImportResult {
  imported: string[]
  duplicates: { name: string; existingId: string }[]
  failed: { name: string; code: string }[]
  createdTabIds: string[]
  /** True when the DM pressed Cancel; files already imported stay. */
  cancelled: boolean
}

export interface ImportProgress {
  /** "scan" = reading the folder before the review popup; "import" = copying the chosen files. */
  phase: 'scan' | 'import'
  done: number
  total: number
  current: string
}

/** Where the review popup suggests putting a file. */
export type TabTarget = { type: 'existing'; tabId: string } | { type: 'new'; name: string } | { type: 'none' }

export interface ScanItem {
  path: string
  /** Path relative to the folder the user picked (or just the file name). */
  relPath: string
  fileName: string
  sizeBytes: number
  durationMs: number
  hash: string
  /** Track already in the library with identical content. */
  duplicateOf: string | null
  /** Set when the file cannot be imported (unsupported, too large, unreadable). */
  errorCode: string | null
  suggestion: {
    title: string
    kind: TrackKind
    tab: TabTarget
    tags: string[]
    sfxCategory: SfxCategory
    /** Short explanation of the guess, e.g. folder "Battle" or genre "Celtic". */
    reason: string
  }
}

export interface ScanResult {
  items: ScanItem[]
  /** Names of the folders the user picked, for the popup title. */
  roots: string[]
}

export interface ReviewedImportItem {
  path: string
  hash: string
  title: string
  kind: TrackKind
  tab: TabTarget
  tags: string[]
  sfxCategory?: SfxCategory
}

export interface Toast {
  level: 'info' | 'success' | 'error'
  code: string
  params?: Record<string, string | number>
}

export interface PackCredit {
  title: string
  author: string
  license: string
  sourceUrl: string
}
