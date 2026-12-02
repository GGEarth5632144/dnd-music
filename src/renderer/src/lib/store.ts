import { create } from 'zustand'
import type { IpcInput } from '@shared/ipc'
import type { AppState, ImportProgress, LibraryView, Settings, Toast, TrackKind } from '@shared/types'
import { ApiError, call } from './api'

export type View = 'console' | 'library' | 'settings' | 'licenses'

export type Dialog =
  | { type: 'import'; paths: string[]; kind: TrackKind; tabId: string | null }
  | { type: 'tab'; tabId: string | null }
  | { type: 'track'; trackId: string }
  | { type: 'pad'; padId: string }
  | { type: 'move'; trackIds: string[]; fromTabId: string | null }
  | { type: 'confirm'; message: string; danger?: boolean; onConfirm: () => void | Promise<void> }

export interface ToastItem extends Toast {
  id: number
  action?: { label: string; run: () => void }
}

interface Store {
  app: AppState | null
  library: LibraryView | null
  settings: Settings | null
  view: View
  selectedTabId: string | null
  showHiddenTabs: boolean
  search: string
  dialog: Dialog | null
  toasts: ToastItem[]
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
  setSearch: (value: string) => void
  openDialog: (dialog: Dialog) => void
  closeDialog: () => void
  pushToast: (toast: Toast, action?: ToastItem['action']) => void
  dismissToast: (id: number) => void
  setImportProgress: (progress: ImportProgress | null) => void
  setPreviewTrackId: (id: string | null) => void
}

let toastSeq = 0

export const useStore = create<Store>((set) => ({
  app: null,
  library: null,
  settings: null,
  view: 'console',
  selectedTabId: null,
  showHiddenTabs: false,
  search: '',
  dialog: null,
  toasts: [],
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
  setSearch: (search) => set({ search }),
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),
  pushToast: (toast, action) => {
    const id = ++toastSeq
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id, action }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), action ? 8000 : 5000)
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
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
    useStore.getState().pushToast({ level: 'error', code, params })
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
