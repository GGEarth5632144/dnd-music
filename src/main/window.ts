import { join } from 'node:path'
import { app, BrowserWindow, Menu, Tray, nativeImage, shell } from 'electron'
import type { Language } from '@shared/types'
import { logger } from './logger'

const NORMAL = { width: 1280, height: 820, minWidth: 960, minHeight: 620 }
const COMPACT = { width: 460, height: 680, minWidth: 400, minHeight: 480 }

const EXTERNAL_HOSTS = ['discord.com', 'github.com', 'support.discord.com', 'opengameart.org', 'freesound.org', 'incompetech.com', 'creativecommons.org', 'ffmpeg.org']

export function iconPath(): string {
  return app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(app.getAppPath(), 'resources', 'icon.png')
}

/** Opens only https links to a short list of known hosts in the user's browser. */
export function openExternalSafe(raw: string): boolean {
  try {
    const url = new URL(raw)
    const allowed = url.protocol === 'https:' && EXTERNAL_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))
    if (!allowed) {
      logger.warn(`Blocked external link: ${url.origin}`)
      return false
    }
    void shell.openExternal(url.toString())
    return true
  } catch {
    return false
  }
}

export function createMainWindow(compact: boolean, alwaysOnTop: boolean): BrowserWindow {
  const size = compact ? COMPACT : NORMAL
  const win = new BrowserWindow({
    ...size,
    show: false,
    title: 'DND Music',
    backgroundColor: '#100f1a',
    autoHideMenuBar: true,
    icon: iconPath(),
    alwaysOnTop,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })
  Menu.setApplicationMenu(null)
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

export function applyWindowMode(win: BrowserWindow, compact: boolean, alwaysOnTop: boolean): void {
  const size = compact ? COMPACT : NORMAL
  win.setMinimumSize(size.minWidth, size.minHeight)
  const [width, height] = win.getSize()
  if (compact && ((width ?? 0) > COMPACT.width + 40 || (height ?? 0) > COMPACT.height + 200)) {
    win.setSize(COMPACT.width, COMPACT.height, true)
  } else if (!compact && ((width ?? 0) < NORMAL.minWidth || (height ?? 0) < NORMAL.minHeight)) {
    win.setSize(NORMAL.width, NORMAL.height, true)
    win.center()
  }
  win.setAlwaysOnTop(alwaysOnTop, 'floating')
}

export interface TrayHandlers {
  show: () => void
  importFolder: () => void
  leave: () => void
  quit: () => void
}

const TRAY_TEXT: Record<Language, { show: string; importFolder: string; leave: string; quit: string; tooltip: string }> = {
  th: { show: 'เปิดหน้าต่าง', importFolder: 'เพิ่มเพลงทั้งโฟลเดอร์...', leave: 'ออกจากห้อง voice', quit: 'ปิดโปรแกรม', tooltip: 'DND Music' },
  en: { show: 'Show window', importFolder: 'Add a music folder...', leave: 'Leave voice channel', quit: 'Quit', tooltip: 'DND Music' }
}

export class AppTray {
  private readonly tray: Tray

  constructor(private readonly handlers: TrayHandlers) {
    this.tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }))
    this.tray.on('double-click', handlers.show)
    this.tray.on('click', handlers.show)
  }

  update(language: Language, inVoice: boolean): void {
    const text = TRAY_TEXT[language]
    this.tray.setToolTip(text.tooltip)
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: text.show, click: this.handlers.show },
        { label: text.importFolder, click: this.handlers.importFolder },
        { label: text.leave, enabled: inVoice, click: this.handlers.leave },
        { type: 'separator' },
        { label: text.quit, click: this.handlers.quit }
      ])
    )
  }

  notify(title: string, content: string): void {
    this.tray.displayBalloon({ title, content, iconType: 'info' })
  }

  destroy(): void {
    this.tray.destroy()
  }
}
