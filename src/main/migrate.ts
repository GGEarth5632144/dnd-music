import {
  LIBRARY_SCHEMA_VERSION,
  LibrarySchema,
  SceneSchema,
  SettingsSchema,
  SfxPadSchema,
  TabSchema,
  TrackSchema,
  type Library,
  type Settings
} from '@shared/types'
import type { z } from 'zod'
import { THAI_MOOD_TAGS } from './library/autotag'

type Raw = Record<string, unknown>

const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * v1 scenes (2.0.x) played "a tab, maybe starting at one track, in the tab's own mode". v2 scenes list their own
 * songs and then say what follows. The tab's mode is copied into the scene so the scene sounds exactly as before.
 */
function migrateSceneV1(scene: Raw, tabs: Raw[], tracks: Raw[]): Raw {
  const { music, startTrackId, ...rest } = scene
  if (music === 'keep') return { ...rest, musicMode: 'keep', queue: [], then: 'shuffle', tabId: null }
  if (music === 'stop') return { ...rest, musicMode: 'set', queue: [], then: 'stop', tabId: null }
  const tab = tabs.find((t) => t.id === scene.tabId)
  const start = typeof startTrackId === 'string' ? startTrackId : null
  const mode = tab?.mode
  if (mode === 'loop_one') {
    // "Loop one" repeated the start track, or the tab's first song when none was picked.
    const trackIds = Array.isArray(tab?.trackIds) ? (tab.trackIds as unknown[]) : []
    const first =
      start ??
      (trackIds.find((id) => tracks.some((t) => t.id === id && t.kind === 'music' && t.hidden !== true)) as string | undefined) ??
      null
    return first
      ? { ...rest, musicMode: 'set', queue: [first], then: 'repeat', tabId: scene.tabId ?? null }
      : { ...rest, musicMode: 'set', queue: [], then: 'shuffle', tabId: scene.tabId ?? null }
  }
  return {
    ...rest,
    musicMode: 'set',
    queue: start ? [start] : [],
    then: mode === 'sequential' ? 'sequential' : 'shuffle',
    tabId: scene.tabId ?? null
  }
}

/**
 * Brings library.json from any earlier version up to the current one. Never throws: anything it does not
 * understand is passed through for the schema (and the salvage step) to judge.
 */
export function migrateLibrary(raw: unknown): unknown {
  if (!isObject(raw)) return raw
  let data: Raw = raw
  const version = typeof data.schemaVersion === 'number' ? data.schemaVersion : 1
  if (version < 2) {
    const tabs = Array.isArray(data.tabs) ? data.tabs.filter(isObject) : []
    const tracks = Array.isArray(data.tracks) ? data.tracks.filter(isObject) : []
    const scenes = Array.isArray(data.scenes)
      ? data.scenes.map((s) => (isObject(s) && 'music' in s && !('musicMode' in s) ? migrateSceneV1(s, tabs, tracks) : s))
      : data.scenes
    data = { ...data, scenes, schemaVersion: 2 }
  }
  // Mood tags written in Thai by versions before 2.2 become the English ones (same format, no version bump).
  const thaiMood = (tag: unknown): tag is string => typeof tag === 'string' && Object.hasOwn(THAI_MOOD_TAGS, tag)
  if (Array.isArray(data.tracks) && data.tracks.some((t) => isObject(t) && Array.isArray(t.tags) && t.tags.some(thaiMood))) {
    data = {
      ...data,
      tracks: data.tracks.map((t) =>
        isObject(t) && Array.isArray(t.tags)
          ? { ...t, tags: [...new Set(t.tags.map((tag) => (thaiMood(tag) ? THAI_MOOD_TAGS[tag] : tag)))] }
          : t
      )
    }
  }
  // Built-in names were Thai/English pairs before 2.3; the app now shows and keeps only the English one.
  const english = (value: unknown): unknown =>
    isObject(value) && typeof value.en === 'string' && value.en.trim() !== '' ? value.en : value
  const named = (list: unknown, key: 'name' | 'label'): unknown =>
    Array.isArray(list) ? list.map((item) => (isObject(item) && isObject(item[key]) ? { ...item, [key]: english(item[key]) } : item)) : list
  data = { ...data, tabs: named(data.tabs, 'name'), sfxPads: named(data.sfxPads, 'label'), scenes: named(data.scenes, 'name') }
  return data
}

export interface Salvaged<T> {
  data: T
  /** How many items (or settings groups) were dropped because they could not be read. */
  dropped: number
}

function keepValid<S extends z.ZodType>(items: unknown, schema: S): { kept: z.output<S>[]; dropped: number } {
  if (!Array.isArray(items)) return { kept: [], dropped: items === undefined ? 0 : 1 }
  const kept: z.output<S>[] = []
  let dropped = 0
  for (const item of items) {
    const parsed = schema.safeParse(item)
    if (parsed.success) kept.push(parsed.data)
    else dropped++
  }
  return { kept, dropped }
}

/**
 * Reads what can be read from a library.json that failed validation, item by item, so one damaged track or
 * scene costs that one entry instead of the whole library.
 */
export function salvageLibrary(raw: unknown): Salvaged<Library> {
  const source: Raw = isObject(raw) ? raw : {}
  const tracks = keepValid(source.tracks, TrackSchema)
  const tabs = keepValid(source.tabs, TabSchema)
  const pads = keepValid(source.sfxPads, SfxPadSchema)
  const scenes = keepValid(source.scenes, SceneSchema)
  const packVersion = typeof source.packVersion === 'number' && Number.isInteger(source.packVersion) && source.packVersion >= 0 ? source.packVersion : 0
  const data = LibrarySchema.parse({
    schemaVersion: LIBRARY_SCHEMA_VERSION,
    packVersion,
    tracks: tracks.kept,
    tabs: tabs.kept,
    sfxPads: pads.kept,
    scenes: scenes.kept,
    scenesSeeded: source.scenesSeeded === true
  })
  return { data, dropped: tracks.dropped + tabs.dropped + pads.dropped + scenes.dropped }
}

/** Keeps every settings group that is still valid and resets only the ones that are not. */
export function salvageSettings(raw: unknown): Salvaged<Settings> {
  let data = SettingsSchema.parse({ schemaVersion: 1 })
  let dropped = 0
  if (!isObject(raw)) return { data, dropped: 1 }
  for (const key of Object.keys(SettingsSchema.shape) as (keyof Settings)[]) {
    if (key === 'schemaVersion' || !(key in raw)) continue
    const candidate = SettingsSchema.safeParse({ ...data, [key]: raw[key] })
    if (candidate.success) data = candidate.data
    else dropped++
  }
  return { data, dropped }
}
