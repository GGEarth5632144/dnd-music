import { create } from 'zustand'
import type { IpcInput } from '@shared/ipc'
import type { Appearance, AppState, BoardKind, Hotkeys, ImportProgress, Layout, LibraryView, PlaybackSettings, Settings, Toast, TrackKind } from '@shared/types'
import { ApiError, call } from './api'
import { showToast, type ToastAction } from './toast'

export type View = 'console' | 'library' | 'settings' | 'licenses'

/** Where the add picker puts what is picked: an SFX or ambience group, or a playlist. */
export type AddTarget = { kind: BoardKind; groupId: string } | { kind: 'music'; tabId: string }

export type Dialog =
  | { type: 'import'; paths: string[]; kind: TrackKind; tabId: string | null }
  | { type: 'tab'; tabId: string | null }
  | { type: 'track'; trackId: string }
  | { type: 'pad'; padId: string }
  | { type: 'move'; trackIds: string[]; fromTabId: string | null }
  | { type: 'scene'; sceneId: string | null }
  /** Make a group (groupId null) or rename one. A new group can start with one sound in it. */
  | { type: 'group'; kind: BoardKind; groupId: string | null; itemId?: string }
  /** Which group one sound (an SFX pad or an ambience loop) is in. */
  | { type: 'groups'; kind: BoardKind; itemId: string }
  /** Pick sounds for a group, or songs from the library for a playlist. */
  | { type: 'addItems'; target: AddTarget }
  | { type: 'confirm'; message: string; danger?: boolean; confirmLabel?: string; onConfirm: () => void | Promise<void> }

export type SidePanelView = 'sfx' | 'ambience'

const SIDE_PANEL_KEY = 'sidePanel'

/** The side panel reopens on the view the DM left it on (kept in this window's storage, not in settings.json). */
function readSidePanel(): SidePanelView {
  try {
    return localStorage.getItem(SIDE_PANEL_KEY) === 'ambience' ? 'ambience' : 'sfx'
  } catch {
    return 'sfx'
  }
}

interface Store {
  app: AppState | null
  library: LibraryView | null
  settings: Settings | null
  view: View
  selectedTabId: string | null
  showHiddenTabs: boolean
  /** What the side panel shows: the SFX pads or the ambience loops. */
  sidePanel: SidePanelView
  /** The group chip chosen on each board ('all' or a group id); kept while the panel switches sides. */
  boardGroup: Record<BoardKind, string>
  search: string
  dialog: Dialog | null
  importProgress: ImportProgress | null
  previewTrackId: string | null
  setupOpen: boolean
  setSetupOpen: (open: boolean) => void
  setApp: (app: AppState) => void
  setLibrary: (library: LibraryView) => void
  setSettings: (settings: Settings) => void
  setView: (view: View) => void
  selectTab: (id: string | null) => void
  setShowHiddenTabs: (value: boolean) => void
  setSidePanel: (view: SidePanelView) => void
  setBoardGroup: (kind: BoardKind, groupId: string) => void
  setSearch: (value: string) => void
  openDialog: (dialog: Dialog) => void
  closeDialog: () => void
  pushToast: (toast: Toast, action?: ToastAction) => void
  setImportProgress: (progress: ImportProgress | null) => void
  setPreviewTrackId: (id: string | null) => void
}

export const useStore = create<Store>((set) => ({
  app: null,
  library: null,
  settings: null,
  view: 'console',
  selectedTabId: null,
  showHiddenTabs: false,
  sidePanel: readSidePanel(),
  boardGroup: { sfx: 'all', ambience: 'all' },
  search: '',
  dialog: null,
  importProgress: null,
  previewTrackId: null,
  setupOpen: false,
  setSetupOpen: (setupOpen) => set({ setupOpen }),
  setApp: (app) => set({ app }),
  setLibrary: (library) => set({ library }),
  setSettings: (settings) => set({ settings }),
  setView: (view) => set({ view }),
  selectTab: (selectedTabId) => set({ selectedTabId, search: '' }),
  setShowHiddenTabs: (showHiddenTabs) => set({ showHiddenTabs }),
  setBoardGroup: (kind, groupId) => set((s) => ({ boardGroup: { ...s.boardGroup, [kind]: groupId } })),
  setSidePanel: (sidePanel) => {
    try {
      localStorage.setItem(SIDE_PANEL_KEY, sidePanel)
    } catch {
      // Only a convenience: the panel simply opens on SFX next time.
    }
    set({ sidePanel })
  },
  setSearch: (search) => set({ search }),
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),
  pushToast: (toast, action) => showToast(toast, action),
  setImportProgress: (importProgress) => set({ importProgress }),
  setPreviewTrackId: (previewTrackId) => set({ previewTrackId })
}))

/** Runs an action and turns failures into an error toast. Returns undefined on failure. */
export async function attempt<T>(promise: Promise<T>): Promise<T | undefined> {
  try {
    return await promise
  } catch (error) {
    const code = error instanceof ApiError ? error.code : 'generic'
    const params = error instanceof ApiError ? error.params : undefined
    showToast({ level: 'error', code, params })
    return undefined
  }
}

/** Like attempt(), for calls without a result: true when the call succeeded. */
export async function succeeded(promise: Promise<unknown>): Promise<boolean> {
  try {
    await promise
    return true
  } catch (error) {
    await attempt(Promise.reject(error))
    return false
  }
}

/**
 * Sound only reaches Discord while the bot is in a voice channel. Until then nothing moves (the mixer is pulled by
 * Discord), so everything that shows "playing" (bars, the rippling song line, the Pause button) shows paused.
 */
export function useAudible(): boolean {
  return useStore((s) => s.app?.voice.status === 'connected')
}

/** Drag-and-drop payload for dragging tracks onto a tab. */
export const TRACK_DRAG_TYPE = 'application/x-dnd-music-tracks'
export interface TrackDragPayload {
  trackIds: string[]
  fromTabId: string | null
}

export async function refreshSettings(): Promise<void> {
  const settings = await call('settings.get')
  useStore.getState().setSettings(settings)
}

export async function updateSettings(patch: IpcInput<'settings.update'>): Promise<void> {
  const settings = await attempt(call('settings.update', patch))
  if (settings) useStore.getState().setSettings(settings)
}

type Group = { appearance: Appearance; layout: Layout; playback: PlaybackSettings; hotkeys: Hotkeys }

/**
 * Changes part of one settings group (appearance, layout, playback, hotkeys). The new values show at once
 * (optimistic) so sliders and pickers feel instant, then the main process confirms and persists them.
 */
export function patchGroup<K extends keyof Group>(group: K, patch: Partial<Group[K]>): void {
  const { settings, setSettings } = useStore.getState()
  if (!settings) return
  const next = { ...settings[group], ...patch } as Group[K]
  setSettings({ ...settings, [group]: next })
  void updateSettings({ [group]: next } as IpcInput<'settings.update'>)
}
