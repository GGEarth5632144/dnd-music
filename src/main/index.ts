import { writeFileSync } from 'node:fs'
import { app, dialog, shell, type BrowserWindow } from 'electron'
import type { IpcEventName, IpcEvents } from '@shared/ipc'
import { SUPPORTED_EXTENSIONS, type AppState, type Toast } from '@shared/types'
import { destroyAllSources } from './audio/ffmpeg-source'
import { BotService } from './discord/bot'
import { fetchBotInfo, inviteUrl } from './discord/rest'
import { VoiceService } from './discord/voice'
import { AppError } from './errors'
import { registerGlobalHotkeys, unregisterGlobalHotkeys } from './hotkeys'
import { registerIpc } from './ipc'
import { Importer } from './library/importer'
import { LibraryService } from './library/service'
import { logger } from './logger'
import { handleMediaProtocol, registerMediaScheme } from './media-protocol'
import { getPaths } from './paths'
import { PlaybackController } from './playback'
import { SettingsService } from './settings'
import { clearToken, loadToken, normalizeToken, saveToken } from './token'
import { checkOnStartup, initUpdater, installUpdateNow, startDownload } from './updater'
import { AppTray, applyWindowMode, createMainWindow, openExternalSafe } from './window'

registerMediaScheme()

if (!app.requestSingleInstanceLock()) {
  // A second copy would log in with the same bot token and fight over the voice connection.
  app.quit()
} else {
  run()
}

function run(): void {
  let win: BrowserWindow | null = null
  let tray: AppTray | null = null
  let quitting = false
  let shutdownDone = false
  let trayHintShown = false
  let updateState: AppState['update'] = { status: 'none', version: null, percent: 0 }

  const showWindow = (): void => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }

  app.on('second-instance', showWindow)
  app.on('window-all-closed', () => app.quit())

  void app.whenReady().then(() => {
    app.setAppUserModelId('com.ggearth.dndmusic')
    const paths = getPaths()
    logger.info(`DND Music ${app.getVersion()} starting (electron ${process.versions.electron})`)

    const settings = new SettingsService(paths)
    const library = new LibraryService(paths)
    const importer = new Importer(library, paths)
    const playback = new PlaybackController(library, settings)
    const bot = new BotService(settings)
    const voice = new VoiceService(playback, settings, () => bot.getClient())
    bot.bindVoice(voice)
    handleMediaProtocol(library)

    const send = <E extends IpcEventName>(event: E, payload: IpcEvents[E]): void => {
      if (win && !win.isDestroyed()) win.webContents.send(event, payload)
    }
    const snapshot = (): AppState => ({
      appVersion: app.getVersion(),
      language: settings.language(),
      bot: bot.snapshot(),
      voice: voice.snapshot(),
      playback: playback.snapshot(),
      update: updateState
    })

    let stateTimer: NodeJS.Timeout | null = null
    const pushState = (): void => {
      if (stateTimer) return
      stateTimer = setTimeout(() => {
        stateTimer = null
        send('state', snapshot())
        tray?.update(settings.language(), voice.isActive())
      }, 40)
    }
    let libraryTimer: NodeJS.Timeout | null = null
    const pushLibrary = (): void => {
      if (libraryTimer) return
      libraryTimer = setTimeout(() => {
        libraryTimer = null
        send('library', library.view())
      }, 50)
    }
    // Toasts raised during startup (e.g. hotkey conflicts) are held until the UI has mounted.
    let rendererReady = false
    const pendingToasts: Toast[] = []
    const toast = (t: Toast): void => {
      if (rendererReady) send('toast', t)
      else pendingToasts.push(t)
    }

    bot.on('changed', pushState)
    voice.on('changed', pushState)
    playback.on('changed', pushState)
    bot.on('toast', toast)
    voice.on('toast', toast)
    library.on('changed', () => {
      playback.reconcile()
      pushLibrary()
    })

    const applyHotkeys = (): void => {
      const failed = registerGlobalHotkeys(settings.get().globalHotkeys, {
        sfx: (slot) => {
          const pad = library.padForSlot(slot)
          if (!pad) return
          try {
            playback.triggerSfx(pad.id)
          } catch (error) {
            logger.warn('Hotkey SFX failed', error)
          }
        },
        togglePause: () => (playback.snapshot().paused ? playback.resume() : playback.pause()),
        panic: () => playback.panic()
      })
      if (failed.length > 0) toast({ level: 'error', code: 'hotkeys.conflict', params: { keys: failed.join(', ') } })
    }

    settings.on('changed', (keys) => {
      if (keys.includes('globalHotkeys')) applyHotkeys()
      if (keys.includes('launchAtLogin') && app.isPackaged) {
        app.setLoginItemSettings({ openAtLogin: settings.get().launchAtLogin })
      }
      if (keys.includes('language') || keys.includes('volumes')) pushState()
      if (keys.includes('autoLeaveMinutes')) voice.onVoiceStateUpdate()
    })

    registerIpc({
      'app.getState': () => snapshot(),
      'app.openExternal': ({ url }) => {
        if (!openExternalSafe(url)) throw new AppError('app.linkBlocked')
      },
      'app.openFolder': async ({ which }) => {
        await shell.openPath(which === 'library' ? paths.libraryRoot : paths.logsDir)
      },
      'app.setWindowMode': ({ compact, alwaysOnTop }) => {
        const next = settings.update({
          ...(compact !== undefined ? { compact } : {}),
          ...(alwaysOnTop !== undefined ? { alwaysOnTop } : {})
        })
        if (win) applyWindowMode(win, next.compact, next.alwaysOnTop)
      },
      'app.installUpdate': () => {
        if (voice.isActive()) throw new AppError('update.inSession')
        if (updateState.status !== 'downloaded') throw new AppError('update.notReady')
        installUpdateNow()
      },
      'update.startupCheck': () => checkOnStartup(),
      'update.download': () => startDownload(),
      'app.getCredits': () => library.credits(),

      'setup.validateToken': ({ token }) => fetchBotInfo(normalizeToken(token)),
      'setup.saveToken': async ({ token }) => {
        const clean = normalizeToken(token)
        const info = await fetchBotInfo(clean)
        saveToken(paths.tokenFile, clean)
        await bot.start(clean)
        return info
      },
      'setup.clearToken': async () => {
        await bot.stop()
        clearToken(paths.tokenFile)
      },
      'setup.getInviteUrl': () => {
        const info = bot.snapshot().info
        if (!info) throw new AppError('bot.offline')
        return inviteUrl(info.applicationId)
      },
      'setup.testSound': () => {
        if (!voice.isActive()) throw new AppError('voice.notConnected')
        playback.playTestTone()
      },

      'voice.joinMine': async () => {
        const where = bot.ownerVoice()
        if (!where) throw new AppError('voice.ownerNotInVoice')
        await voice.join(where.guildId, where.channelId)
      },
      'voice.join': ({ guildId, channelId }) => voice.join(guildId, channelId),
      'voice.leave': () => voice.leave(),

      'library.get': () => library.view(),
      'library.pickPaths': async ({ mode }) => {
        const options = {
          properties:
            mode === 'files'
              ? (['openFile', 'multiSelections'] as const)
              : (['openDirectory', 'multiSelections'] as const),
          filters: mode === 'files' ? [{ name: 'Audio', extensions: SUPPORTED_EXTENSIONS.map((e) => e.slice(1)) }] : []
        }
        const result = win
          ? await dialog.showOpenDialog(win, { ...options, properties: [...options.properties] })
          : await dialog.showOpenDialog({ ...options, properties: [...options.properties] })
        return result.canceled ? [] : result.filePaths
      },
      'library.import': (request) => importer.run(request, (progress) => send('import.progress', progress)),
      'library.scan': ({ paths, fallbackTabId }) =>
        importer.scan(
          paths,
          {
            language: settings.language(),
            fallback: fallbackTabId && library.view().tabs.some((t) => t.id === fallbackTabId)
              ? { type: 'existing', tabId: fallbackTabId }
              : { type: 'none' }
          },
          (progress) => send('import.progress', progress)
        ),
      'library.importReviewed': ({ items }) => importer.importReviewed(items, (progress) => send('import.progress', progress)),
      'library.cancelImport': () => importer.cancel(),
      'library.updateTrack': ({ id, ...patch }) => library.updateTrack(id, patch),
      'library.deleteTrack': ({ id }) => {
        playback.releaseTrack(id)
        library.deleteTrack(id)
      },
      'library.setTrackHidden': ({ id, hidden }) => {
        if (hidden) playback.releaseTrack(id)
        library.setTrackHidden(id, hidden)
      },

      'tabs.create': ({ name, icon, color }) => library.createTab(name, icon, color),
      'tabs.update': ({ id, ...patch }) => library.updateTab(id, patch),
      'tabs.reorder': ({ ids }) => library.reorderTabs(ids),
      'tabs.setHidden': ({ id, hidden }) => library.setTabHidden(id, hidden),
      'tabs.delete': ({ id }) => library.deleteTab(id),
      'tabs.reset': ({ id }) => library.resetTab(id),
      'tabs.addTracks': ({ tabId, trackIds }) => library.addTracksToTab(tabId, trackIds),
      'tabs.removeTrack': ({ tabId, trackId }) => library.removeTrackFromTab(tabId, trackId),
      'tabs.moveTracks': ({ trackIds, fromTabId, toTabId, mode }) => library.moveTracks(trackIds, fromTabId, toTabId, mode),
      'library.tagTracks': ({ trackIds, add, remove }) => library.tagTracks(trackIds, add, remove),

      'sfx.updatePad': ({ id, ...patch }) => library.updatePad(id, patch),
      'sfx.deletePad': ({ id }) => library.deletePad(id),

      'playback.playTrack': ({ trackId, tabId }) => playback.playTrack(trackId, tabId),
      'playback.playTab': ({ tabId }) => playback.playTab(tabId),
      'playback.next': () => playback.next(),
      'playback.stop': () => playback.stop(),
      'playback.pause': () => playback.pause(),
      'playback.resume': () => playback.resume(),
      'playback.panic': () => playback.panic(),
      'playback.toggleAmbience': ({ trackId }) => playback.toggleAmbience(trackId),
      'playback.triggerSfx': ({ padId }) => playback.triggerSfx(padId),
      'playback.setVolume': ({ bus, value }) => playback.setVolume(bus, value),

      'settings.get': () => settings.get(),
      'settings.update': (patch) => settings.update(patch)
    })

    const initial = settings.get()
    win = createMainWindow(initial.compact, initial.alwaysOnTop)
    win.webContents.on('did-finish-load', () => {
      setTimeout(() => {
        rendererReady = true
        for (const t of pendingToasts.splice(0)) send('toast', t)
      }, 1500)
    })

    // Automated smoke test hook: DND_MUSIC_CAPTURE=<png path> renders the UI, saves a screenshot and exits.
    // DND_MUSIC_CAPTURE_CLICK=<data-testid> clicks one element first (for example to skip the setup wizard).
    const capturePath = process.env.DND_MUSIC_CAPTURE
    if (capturePath) {
      const clickIds = (process.env.DND_MUSIC_CAPTURE_CLICK ?? '')
        .split(',')
        .map((id) => id.replace(/[^\w-]/g, ''))
        .filter(Boolean)
      const importPath = process.env.DND_MUSIC_CAPTURE_IMPORT
      win.webContents.once('did-finish-load', () => {
        if (importPath) setTimeout(() => send('import.open', { paths: [importPath] }), 1200 + clickIds.length * 400 + 300)
        clickIds.forEach((id, i) => {
          setTimeout(() => {
            void win?.webContents.executeJavaScript(`document.querySelector('[data-testid="${id}"]')?.click()`)
          }, 1200 + i * 400)
        })
        setTimeout(() => {
          void win
            ?.capturePage()
            .then((image) => writeFileSync(capturePath, image.toPNG()))
            .catch((error: unknown) => logger.error('Capture failed', error))
            .finally(() => app.quit())
        }, importPath ? 9000 : 3000)
      })
    }
    win.on('close', (event) => {
      if (quitting) return
      // Closing the window during a session keeps the music going from the tray.
      if (voice.isActive()) {
        event.preventDefault()
        win?.hide()
        if (!trayHintShown) {
          trayHintShown = true
          const th = settings.language() === 'th'
          tray?.notify(
            'DND Music',
            th ? 'แอปยังทำงานอยู่ใน tray ระหว่างที่ bot อยู่ในห้อง voice' : 'Still running in the tray while the bot is in voice.'
          )
        }
      }
    })

    const importFolderFromTray = async (): Promise<void> => {
      showWindow()
      const picked = win
        ? await dialog.showOpenDialog(win, { properties: ['openDirectory', 'multiSelections'] })
        : await dialog.showOpenDialog({ properties: ['openDirectory', 'multiSelections'] })
      if (!picked.canceled && picked.filePaths.length > 0) send('import.open', { paths: picked.filePaths })
    }
    tray = new AppTray({
      show: showWindow,
      importFolder: () => void importFolderFromTray(),
      leave: () => void voice.leave(),
      quit: () => app.quit()
    })
    tray.update(settings.language(), false)
    applyHotkeys()
    initUpdater((state) => {
      updateState = state
      pushState()
    })

    const token = loadToken(paths.tokenFile)
    if (token) bot.start(token).catch(() => undefined)

    app.on('before-quit', (event) => {
      if (shutdownDone) return
      event.preventDefault()
      if (quitting) return
      quitting = true
      void (async () => {
        try {
          await voice.leave(voice.isActive() ? 1200 : 0)
          await bot.stop()
        } catch (error) {
          logger.warn('Shutdown cleanup failed', error)
        }
        playback.dispose()
        destroyAllSources()
        library.flush()
        settings.flush()
        unregisterGlobalHotkeys()
        tray?.destroy()
        shutdownDone = true
        app.quit()
      })()
    })
  })
}
