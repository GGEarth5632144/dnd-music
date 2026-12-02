import { readFileSync } from 'node:fs'
import { app, net } from 'electron'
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
    .replace(/>\s*\n\s*</g, '><') // GitHub puts a line break between block tags; the rules below set the spacing
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h\d|ul|ol)>/gi, '\n\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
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

/** Where the long notes live: `release-notes/v<version>.full.md` inside that version's tag. */
const FULL_NOTES_URL = 'https://raw.githubusercontent.com/GGEarth5632144/dnd-music/v{v}/release-notes/v{v}.full.md'
const FULL_NOTES_TIMEOUT_MS = 3000

/** Markdown from the full notes file as the plain text the update screen shows. */
export function markdownNotesText(markdown: string): string {
  return markdown
    .replace(/\r\n/g, '\n')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[*+]\s+/gm, '- ')
    .replace(/\*\*|__|`/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 8000)
}

/**
 * The GitHub release body must stay short, because 2.0.1 and 2.1.0 cannot scroll it. Versions after them read
 * the long notes from the repository instead, and fall back to the short body when that file is missing or slow.
 */
async function fullNotes(version: string): Promise<string | null> {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return null
  try {
    const res = await net.fetch(FULL_NOTES_URL.replaceAll('{v}', version), { signal: AbortSignal.timeout(FULL_NOTES_TIMEOUT_MS) })
    if (!res.ok) return null
    const text = markdownNotesText(await res.text())
    return text || null
  } catch (error) {
    logger.info('Full release notes unavailable', error)
    return null
  }
}

/**
 * Screenshot runs only: DND_MUSIC_CAPTURE_UPDATE=<file> shows the update screen with those notes, so release
 * notes can be checked against the screen before they go out.
 */
function captureUpdate(): StartupUpdateResult | null {
  const file = process.env.DND_MUSIC_CAPTURE ? process.env.DND_MUSIC_CAPTURE_UPDATE : undefined
  if (!file) return null
  const content = readFileSync(file, 'utf8')
  // A .md file previews full notes (`<tag>.full.md`); anything else is treated as the HTML of a GitHub release.
  return { status: 'available', version: '9.9.9', notes: file.endsWith('.md') ? markdownNotesText(content) : releaseNotesText(content) }
}

/** Runs once when the app opens. Gives up after 5 seconds so a slow or missing connection never blocks the app. */
export async function checkOnStartup(): Promise<StartupUpdateResult> {
  const captured = captureUpdate()
  if (captured) return captured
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
    const version = result.updateInfo.version
    set({ status: 'available', version })
    const notes = (await fullNotes(version)) ?? releaseNotesText(result.updateInfo.releaseNotes)
    return { status: 'available', version, notes }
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
