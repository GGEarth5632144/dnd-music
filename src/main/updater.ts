import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { AppState } from '@shared/types'
import { logger } from './logger'

type UpdateState = AppState['update']

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

/**
 * Checks GitHub Releases for a newer published version, downloads it in the background
 * and installs it when the app quits, so an update never interrupts a session.
 */
export function initUpdater(onChange: (state: UpdateState) => void): void {
  if (!app.isPackaged) return
  autoUpdater.logger = {
    info: (m: unknown) => logger.info('[updater]', m),
    warn: (m: unknown) => logger.warn('[updater]', m),
    error: (m: unknown) => logger.error('[updater]', m),
    debug: () => undefined
  }
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('update-available', (info) => onChange({ status: 'available', version: info.version }))
  autoUpdater.on('update-downloaded', (info) => onChange({ status: 'downloaded', version: info.version }))
  autoUpdater.on('error', (error) => logger.warn('Update check failed', error))
  const check = (): void => {
    autoUpdater.checkForUpdates().catch((error: unknown) => logger.warn('Update check failed', error))
  }
  check()
  setInterval(check, CHECK_INTERVAL_MS).unref()
}

export function installUpdateNow(): void {
  autoUpdater.quitAndInstall(true, true)
}
