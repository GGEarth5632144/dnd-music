import { MAX_AMBIENCE_LAYERS, MAX_RANDOM_SFX, MAX_SCENE_SONGS, type Library, type Scene } from '@shared/types'

type StarterScene = Pick<Scene, 'id' | 'name' | 'icon'> & Partial<Omit<Scene, 'id' | 'name' | 'icon' | 'createdAt'>>

/**
 * Scenes a new library starts with, built on the default pack's tabs and ambience. They show the three kinds
 * of switch a DM makes at the table: a full change of place, a fight that keeps the surroundings, and a weather
 * change that keeps the music. Music tabs are empty until the DM imports songs; the ambience plays at once.
 */
export const STARTER_SCENES: StarterScene[] = [
  {
    id: 'builtin.scene.tavern',
    name: { th: 'พักที่โรงเตี๊ยม', en: 'Tavern evening' },
    icon: 'beer',
    tabId: 'builtin.tavern',
    ambienceIds: ['builtin.amb.tavern-crowd', 'builtin.amb.fire']
  },
  {
    id: 'builtin.scene.road',
    name: { th: 'เดินทางในป่า', en: 'Forest road' },
    icon: 'tree',
    tabId: 'builtin.travel',
    ambienceIds: ['builtin.amb.forest', 'builtin.amb.river']
  },
  {
    id: 'builtin.scene.dungeon',
    name: { th: 'สำรวจดันเจี้ยน', en: 'Dungeon crawl' },
    icon: 'skull',
    tabId: 'builtin.dungeon',
    ambienceIds: ['builtin.amb.dungeon', 'builtin.amb.cave']
  },
  {
    id: 'builtin.scene.combat',
    name: { th: 'ทอยลำดับต่อสู้', en: 'Roll initiative' },
    icon: 'swords',
    tabId: 'builtin.combat',
    keepAmbience: true
  },
  {
    id: 'builtin.scene.boss',
    name: { th: 'บอสปรากฏตัว', en: 'The boss appears' },
    icon: 'crown',
    tabId: 'builtin.boss',
    ambienceIds: ['builtin.amb.dark-1']
  },
  {
    id: 'builtin.scene.camp',
    name: { th: 'ตั้งแคมป์กลางคืน', en: 'Night camp' },
    icon: 'tent',
    tabId: 'builtin.rest',
    ambienceIds: ['builtin.amb.fire', 'builtin.amb.night']
  },
  {
    id: 'builtin.scene.storm',
    name: { th: 'พายุเข้า', en: 'Storm rolls in' },
    icon: 'storm',
    musicMode: 'keep',
    ambienceIds: ['builtin.amb.rain', 'builtin.amb.wind']
  }
]

export function emptyScene(id: string, name: Scene['name'], createdAt: number): Scene {
  return {
    id,
    name,
    icon: 'map',
    image: null,
    musicMode: 'set',
    queue: [],
    then: 'shuffle',
    tabId: null,
    keepAmbience: false,
    ambienceIds: [],
    randomSfx: { padIds: [], minSec: 20, maxSec: 60 },
    volumes: null,
    hotkey: '',
    createdAt
  }
}

/** True when the scene's music settings would play something (or deliberately stop the music). */
export function sceneSetsMusic(scene: Pick<Scene, 'musicMode' | 'queue' | 'then' | 'tabId'>): boolean {
  if (scene.musicMode === 'keep') return false
  if (scene.queue.length > 0) return true
  if (scene.then === 'stop') return true
  return (scene.then === 'shuffle' || scene.then === 'sequential') && scene.tabId !== null
}

/**
 * Drops references a scene can no longer use: a deleted playlist, songs that are gone or not music, ambience
 * that is gone or not ambience, effects whose pad was removed. Keeps at most three ambience loops, like the mixer.
 * A scene left with nothing to play keeps the current music rather than silencing it.
 */
export function sanitizeScene(scene: Scene, library: Pick<Library, 'tabs' | 'tracks' | 'sfxPads'>): Scene {
  const isKind = (id: string, kind: 'music' | 'ambience'): boolean => library.tracks.some((t) => t.id === id && t.kind === kind)
  const tab = scene.tabId ? library.tabs.find((t) => t.id === scene.tabId) : undefined
  const minSec = Math.min(scene.randomSfx.minSec, scene.randomSfx.maxSec)
  const maxSec = Math.max(scene.randomSfx.minSec, scene.randomSfx.maxSec)
  const next: Scene = {
    ...scene,
    queue: scene.queue.filter((id) => isKind(id, 'music')).slice(0, MAX_SCENE_SONGS),
    tabId: tab ? tab.id : null,
    ambienceIds: [...new Set(scene.ambienceIds)].filter((id) => isKind(id, 'ambience')).slice(0, MAX_AMBIENCE_LAYERS),
    randomSfx: {
      padIds: [...new Set(scene.randomSfx.padIds)].filter((id) => library.sfxPads.some((p) => p.id === id)).slice(0, MAX_RANDOM_SFX),
      minSec,
      maxSec
    }
  }
  // A scene left with nothing to play (its songs and playlist are gone) keeps the current music rather than cutting it.
  if (next.musicMode === 'set' && !sceneSetsMusic(next)) next.musicMode = 'keep'
  return next
}

/** Adds the starter scenes once, keeping only what this library actually has. Returns true when it changed. */
export function seedStarterScenes(data: Library, now = Date.now()): boolean {
  if (data.scenesSeeded) return false
  const existing = new Set(data.scenes.map((s) => s.id))
  for (const starter of STARTER_SCENES) {
    if (existing.has(starter.id)) continue
    const scene: Scene = { ...emptyScene(starter.id, starter.name, now), ...starter }
    const clean = sanitizeScene(scene, data)
    // Skip a starter scene that would do nothing in this library (no playlist, no ambience, no fight switch).
    if (!sceneSetsMusic(clean) && clean.ambienceIds.length === 0) continue
    data.scenes.push(clean)
  }
  data.scenesSeeded = true
  return true
}
