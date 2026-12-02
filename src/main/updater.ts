import { app } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import type { AppState, StartupUpdateResult } from '@shared/types'
import { logger } from './logger'

type UpdateState = AppState['update']

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
const STARTUP_TIMEOUT_MS = 5000

let state: UpdateState = { status: 'none', version: null, percent: 0 }
let notify: (state: UpdateState) => void = () => undefined
let downloading = false

function set(next: Partial<UpdateState>): void {
  state = { ...state, ...next }
  notify(state)
}

/** GitHub release notes arrive as HTML (or a list of them); the UI shows plain text. */
export function releaseNotesText(notes: UpdateInfo['releaseNotes']): string {
  const raw = Array.isArray(notes) ? notes.map((n) => n.note ?? '').join('\n\n') : (notes ?? '')
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<li>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 4000)
}

/**
 * Updates come from GitHub Releases. Downloads are differential (blockmap), so only changed parts are fetched.
 * Nothing downloads until the user chooses on the startup screen, or a background check finds a new version later.
 */
export function initUpdater(onChange: (state: UpdateState) => void): void {
  notify = onChange
  if (!app.isPackaged) return
  autoUpdater.logger = {
    info: (m: unknown) => logger.info('[updater]', m),
    warn: (m: unknown) => logger.warn('[updater]', m),
    error: (m: unknown) => logger.error('[updater]', m),
    debug: () => undefined
  }
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('update-available', (info) => set({ status: 'available', version: info.version }))
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info) => {
    downloading = false
    set({ status: 'downloaded', version: info.version, percent: 100 })
  })
  autoUpdater.on('error', (error) => {
    downloading = false
    logger.warn('Updater error', error)
    if (state.status === 'downloading') set({ status: 'error' })
  })
  // Later checks (the app may stay open for a whole evening) download quietly and install on quit.
  setInterval(() => {
    autoUpdater
      .checkForUpdates()
      .then((result) => {
        if (result?.isUpdateAvailable) startDownload()
      })
      .catch((error: unknown) => logger.warn('Background update check failed', error))
  }, CHECK_INTERVAL_MS).unref()
}

/** Runs once when the app opens. Gives up after 5 seconds so a slow or missing connection never blocks the app. */
export async function checkOnStartup(): Promise<StartupUpdateResult> {
  if (!app.isPackaged) return { status: 'none', version: null, notes: '' }
  set({ status: 'checking' })
  try {
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), STARTUP_TIMEOUT_MS))
    const result = await Promise.race([autoUpdater.checkForUpdates(), timeout])
    if (!result) {
      logger.warn('Startup update check timed out')
      set({ status: 'none' })
      return { status: 'skipped', version: null, notes: '' }
    }
    if (!result.isUpdateAvailable) {
      set({ status: 'none' })
      return { status: 'none', version: null, notes: '' }
    }
    set({ status: 'available', version: result.updateInfo.version })
    return { status: 'available', version: result.updateInfo.version, notes: releaseNotesText(result.updateInfo.releaseNotes) }
  } catch (error) {
    logger.warn('Startup update check failed', error)
    set({ status: 'none' })
    return { status: 'skipped', version: null, notes: '' }
  }
}

export function startDownload(): void {
  if (downloading || state.status === 'downloaded') return
  downloading = true
  set({ status: 'downloading', percent: 0 })
  autoUpdater.downloadUpdate().catch((error: unknown) => {
    downloading = false
    logger.warn('Update download failed', error)
    set({ status: 'error' })
  })
}

export function installUpdateNow(): void {
  // Silent install, then relaunch the app.
  autoUpdater.quitAndInstall(true, true)
}

export function updateState(): UpdateState {
  return state
}
