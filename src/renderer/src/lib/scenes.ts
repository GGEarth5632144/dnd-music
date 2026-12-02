import type { TFunction } from 'i18next'
import type { AppState, Language, LibraryView, Scene, SceneMusic } from '@shared/types'
import { text } from './format'

export type SceneDraft = Pick<Scene, 'icon' | 'music' | 'tabId' | 'startTrackId' | 'keepAmbience' | 'ambienceIds' | 'volumes' | 'hotkey'>

/** Music a tab can actually play (not hidden, music only). */
export function playableCount(library: LibraryView, tabId: string | null): number {
  const tab = tabId ? library.tabs.find((t) => t.id === tabId) : undefined
  if (!tab) return 0
  return tab.trackIds.filter((id) => library.tracks.some((t) => t.id === id && t.kind === 'music' && !t.hidden)).length
}

/** How the current playback would be saved as a scene ("update from what is playing"). */
export function captureMusic(playback: AppState['playback']): { music: SceneMusic; tabId: string | null } {
  if (playback.activeTabId) return { music: 'tab', tabId: playback.activeTabId }
  // Music started from the Library page has no playlist to come back to: leave it running.
  return { music: playback.music ? 'keep' : 'stop', tabId: null }
}

/**
 * A new scene starts from what is playing right now, so the DM sets the mood by ear and then saves it.
 * With nothing playing it starts from the tab open on screen.
 */
export function draftFromPlayback(playback: AppState['playback'], library: LibraryView, selectedTabId: string | null): SceneDraft {
  const captured = captureMusic(playback)
  const fallbackTab = selectedTabId ?? library.tabs.find((t) => !t.hidden)?.id ?? null
  const music = captured.music === 'stop' && fallbackTab ? { music: 'tab' as const, tabId: fallbackTab } : captured
  const tab = music.tabId ? library.tabs.find((t) => t.id === music.tabId) : undefined
  return {
    icon: tab?.icon ?? 'map',
    ...music,
    startTrackId: null,
    keepAmbience: false,
    ambienceIds: [...playback.ambience],
    volumes: null,
    hotkey: ''
  }
}

export interface SceneSummary {
  /** Playlist name, or what happens to the music. */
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
  let music: string
  if (scene.music === 'tab') {
    const tab = library.tabs.find((x) => x.id === scene.tabId)
    const name = tab ? text(tab.name, lang) : '?'
    music = playableCount(library, scene.tabId) === 0 ? t('scenes.summary.noSongs', { name }) : name
  } else {
    music = scene.music === 'keep' ? t('scenes.summary.keepMusic') : t('scenes.summary.stopMusic')
  }
  const names = scene.ambienceIds.map((id) => library.tracks.find((x) => x.id === id)?.title ?? '?')
  return {
    music,
    ambience: scene.keepAmbience ? t('scenes.summary.keepAmbience') : names.length > 0 ? names.join(', ') : t('scenes.summary.silence'),
    ambienceBadge: scene.keepAmbience ? t('scenes.summary.same') : names.length > 0 ? String(names.length) : ''
  }
}
