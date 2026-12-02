import { z } from 'zod'

export const TRACK_KINDS = ['music', 'ambience', 'sfx'] as const
export type TrackKind = (typeof TRACK_KINDS)[number]

export const PLAYBACK_MODES = ['shuffle', 'sequential', 'loop_one'] as const
export type PlaybackMode = (typeof PLAYBACK_MODES)[number]

export const SFX_CATEGORIES = ['combat', 'magic', 'nature', 'town', 'other'] as const
export type SfxCategory = (typeof SFX_CATEGORIES)[number]

export const BUSES = ['master', 'music', 'ambience', 'sfx'] as const
export type Bus = (typeof BUSES)[number]

export const LANGUAGES = ['th', 'en'] as const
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
  'coins'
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
export const MAX_AMBIENCE_LAYERS = 3
export const MAX_SFX_LAYERS = 4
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
  hidden: z.boolean().default(false)
})
export type SfxPad = z.infer<typeof SfxPadSchema>

export const LibrarySchema = z.object({
  schemaVersion: z.literal(1),
  packVersion: z.number().int().nonnegative().default(0),
  tracks: z.array(TrackSchema).default([]),
  tabs: z.array(TabSchema).default([]),
  sfxPads: z.array(SfxPadSchema).default([])
})
export type Library = z.infer<typeof LibrarySchema>

export const VolumesSchema = z.object({
  master: z.number().min(0).max(1).default(0.8),
  music: z.number().min(0).max(1).default(0.8),
  ambience: z.number().min(0).max(1).default(0.6),
  sfx: z.number().min(0).max(1).default(0.9)
})
export type Volumes = z.infer<typeof VolumesSchema>

export const SettingsSchema = z.object({
  schemaVersion: z.literal(1),
  /** null = follow the operating system language. */
  language: z.enum(LANGUAGES).nullable().default(null),
  crossfadeMs: z.number().int().min(0).max(15000).default(3000),
  /** 0 disables auto-leave. */
  autoLeaveMinutes: z.number().int().min(0).max(120).default(5),
  dmRoleIds: z.array(z.string()).default([]),
  globalHotkeys: z.boolean().default(true),
  launchAtLogin: z.boolean().default(false),
  previewDeviceId: z.string().default('default'),
  volumes: VolumesSchema.default({ master: 0.8, music: 0.8, ambience: 0.6, sfx: 0.9 }),
  compact: z.boolean().default(false),
  alwaysOnTop: z.boolean().default(false)
})
export type Settings = z.infer<typeof SettingsSchema>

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
    music: { trackId: string; positionMs: number; durationMs: number } | null
    ambience: string[]
    sfx: string[]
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
