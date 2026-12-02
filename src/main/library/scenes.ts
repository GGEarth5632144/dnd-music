import { MAX_AMBIENCE_LAYERS, type Library, type Scene } from '@shared/types'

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
    music: 'keep',
    ambienceIds: ['builtin.amb.rain', 'builtin.amb.wind']
  }
]

/**
 * Drops references a scene can no longer use: a deleted tab, a start track that is not music in that tab,
 * ambience that is gone or not ambience. Keeps at most three ambience loops, like the mixer.
 */
export function sanitizeScene(scene: Scene, library: Pick<Library, 'tabs' | 'tracks'>): Scene {
  const tab = scene.tabId ? library.tabs.find((t) => t.id === scene.tabId) : undefined
  const isKind = (id: string, kind: 'music' | 'ambience'): boolean => library.tracks.some((t) => t.id === id && t.kind === kind)
  const startTrackId =
    tab && scene.startTrackId && tab.trackIds.includes(scene.startTrackId) && isKind(scene.startTrackId, 'music') ? scene.startTrackId : null
  return {
    ...scene,
    tabId: tab ? tab.id : null,
    // A scene whose playlist was deleted keeps working for its ambience instead of stopping the music.
    music: scene.music === 'tab' && !tab ? 'keep' : scene.music,
    startTrackId,
    ambienceIds: [...new Set(scene.ambienceIds)].filter((id) => isKind(id, 'ambience')).slice(0, MAX_AMBIENCE_LAYERS)
  }
}

/** Adds the starter scenes once, keeping only what this library actually has. Returns true when it changed. */
export function seedStarterScenes(data: Library, now = Date.now()): boolean {
  if (data.scenesSeeded) return false
  const existing = new Set(data.scenes.map((s) => s.id))
  for (const starter of STARTER_SCENES) {
    if (existing.has(starter.id)) continue
    const scene: Scene = {
      music: 'tab',
      tabId: null,
      startTrackId: null,
      keepAmbience: false,
      ambienceIds: [],
      volumes: null,
      hotkey: '',
      ...starter,
      createdAt: now
    }
    const clean = sanitizeScene(scene, data)
    // Skip a starter scene that would do nothing in this library (no playlist, no ambience, no fight switch).
    if (clean.music === 'keep' && clean.ambienceIds.length === 0) continue
    data.scenes.push(clean)
  }
  data.scenesSeeded = true
  return true
}
