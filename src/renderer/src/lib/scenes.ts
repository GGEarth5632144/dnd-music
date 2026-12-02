import type { TFunction } from 'i18next'
import type { AppState, Language, LibraryView, Scene } from '@shared/types'
import { text } from './format'

export type SceneMusicFields = Pick<Scene, 'musicMode' | 'queue' | 'then' | 'tabId'>
export type SceneDraft = SceneMusicFields & Pick<Scene, 'icon' | 'keepAmbience' | 'ambienceIds' | 'randomSfx' | 'volumes' | 'hotkey'>

/** Music a tab can actually play (not hidden, music only). */
export function playableCount(library: LibraryView, tabId: string | null): number {
  const tab = tabId ? library.tabs.find((t) => t.id === tabId) : undefined
  if (!tab) return 0
  return tab.trackIds.filter((id) => library.tracks.some((t) => t.id === id && t.kind === 'music' && !t.hidden)).length
}

/** How a playlist continues after the scene's own songs: in its own order when the tab is set to play in order. */
function playlistThen(library: LibraryView, tabId: string): Scene['then'] {
  return library.tabs.find((t) => t.id === tabId)?.mode === 'sequential' ? 'sequential' : 'shuffle'
}

/** How the current playback would be saved as a scene ("update from what is playing"). */
export function captureMusic(playback: AppState['playback'], library: LibraryView): SceneMusicFields {
  if (playback.activeTabId) return { musicMode: 'set', queue: [], then: playlistThen(library, playback.activeTabId), tabId: playback.activeTabId }
  // A song started from the Library page has no playlist behind it: the scene repeats that song.
  if (playback.music) return { musicMode: 'set', queue: [playback.music.trackId], then: 'repeat', tabId: null }
  return { musicMode: 'set', queue: [], then: 'stop', tabId: null }
}

/**
 * A new scene starts from what is playing right now, so the DM sets the mood by ear and then saves it.
 * With nothing playing it starts from the tab open on screen.
 */
export function draftFromPlayback(playback: AppState['playback'], library: LibraryView, selectedTabId: string | null): SceneDraft {
  let music = captureMusic(playback, library)
  const fallbackTab = selectedTabId ?? library.tabs.find((t) => !t.hidden)?.id ?? null
  if (music.then === 'stop' && fallbackTab) music = { musicMode: 'set', queue: [], then: playlistThen(library, fallbackTab), tabId: fallbackTab }
  const tab = music.tabId ? library.tabs.find((t) => t.id === music.tabId) : undefined
  return {
    icon: tab?.icon ?? 'map',
    ...music,
    keepAmbience: false,
    ambienceIds: [...playback.ambience],
    randomSfx: { padIds: [], minSec: 20, maxSec: 60 },
    volumes: null,
    hotkey: ''
  }
}

export function usesPlaylist(then: Scene['then']): boolean {
  return then === 'shuffle' || then === 'sequential'
}

export interface SceneSummary {
  /** Songs and playlist, or what happens to the music. */
  music: string
  /** Ambience names for the tooltip. */
  ambience: string
  /** Short badge after the music line: the number of loops, "same" when kept, empty when silent. */
  ambienceBadge: string
}

/**
 * What a scene does, short enough for its card. A playlist without songs yet (every built-in tab on a fresh
 * install) reads as a calm note, not a warning.
 */
export function sceneSummary(scene: Scene, library: LibraryView, lang: Language, t: TFunction): SceneSummary {
  const parts: string[] = []
  if (scene.musicMode === 'keep') {
    parts.push(t('scenes.summary.keepMusic'))
  } else {
    const first = scene.queue[0] ? library.tracks.find((x) => x.id === scene.queue[0]) : undefined
    if (first) parts.push(scene.queue.length > 1 ? `${first.title} +${scene.queue.length - 1}` : first.title)
    const tab = scene.tabId ? library.tabs.find((x) => x.id === scene.tabId) : undefined
    if (usesPlaylist(scene.then) && tab) {
      const name = text(tab.name, lang)
      parts.push(playableCount(library, tab.id) === 0 ? t('scenes.summary.noSongs', { name }) : name)
    } else if (scene.then === 'repeat' && first) {
      parts.push(t('scenes.summary.repeat'))
    }
    if (parts.length === 0) parts.push(t('scenes.summary.stopMusic'))
  }
  const names = scene.ambienceIds.map((id) => library.tracks.find((x) => x.id === id)?.title ?? '?')
  return {
    music: parts.join(' > '),
    ambience: scene.keepAmbience ? t('scenes.summary.keepAmbience') : names.length > 0 ? names.join(', ') : t('scenes.summary.silence'),
    ambienceBadge: scene.keepAmbience ? t('scenes.summary.same') : names.length > 0 ? String(names.length) : ''
  }
}

/** The picture URL for a scene card; the file name in the query makes a new picture show at once. */
export function sceneImageUrl(scene: Pick<Scene, 'id' | 'image'>): string | null {
  return scene.image ? `media://scene/${encodeURIComponent(scene.id)}?v=${encodeURIComponent(scene.image)}` : null
}
