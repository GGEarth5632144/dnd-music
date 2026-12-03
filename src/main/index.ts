import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, dialog, nativeTheme, shell, type BrowserWindow } from 'electron'
import type { IpcEventName, IpcEvents } from '@shared/ipc'
import { SUPPORTED_EXTENSIONS, type AppState, type LibraryMoveProgress, type Toast } from '@shared/types'
import { destroyAllSources } from './audio/ffmpeg-source'
import { backupOnVersionChange, createBackup, listBackups, restoreBackup } from './backups'
import { exportSetup, extractSetupFiles, mergeImportedLibrary, mergeImportedSettings, readSetup, TRANSFER_EXTENSION } from './data-transfer'
import { BotService } from './discord/bot'
import { fetchBotInfo, inviteUrl } from './discord/rest'
import { VoiceService } from './discord/voice'
import { AppError, isAppError } from './errors'
import { registerGlobalHotkeys, unregisterGlobalHotkeys } from './hotkeys'
import { registerIpc } from './ipc'
import { Importer } from './library/importer'
import { copyLibrary, freeBytes, measureLibrary, removeOldLibrary, samePath, targetFor, writeLibraryPointer } from './library/location'
import { LibraryService } from './library/service'
import { logger } from './logger'
import { handleMediaProtocol, registerMediaScheme } from './media-protocol'
import { getPaths } from './paths'
import { PlaybackController } from './playback'
import { IMAGE_EXTENSIONS, storeSceneImage } from './scene-images'
import { SettingsService } from './settings'
import { clearToken, loadToken, normalizeToken, saveToken } from './token'
import { checkOnStartup, initUpdater, installUpdateNow, startDownload } from './updater'
import { AppTray, applyAlwaysOnTop, applyTitleBar, createMainWindow, openExternalSafe } from './window'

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

    // Before anything reads (and possibly migrates) the data: keep a copy as the previous version left it.
    const updateBackup = backupOnVersionChange(paths, app.getVersion())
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
    // Scene hotkeys live in the library, so a scene edit re-registers the global shortcuts when its key changed.
    const sceneKeys = (): string => library.view().scenes.map((s) => `${s.id}=${s.hotkey}`).join('|')
    let registeredSceneKeys = sceneKeys()
    library.on('changed', () => {
      playback.reconcile()
      pushLibrary()
      if (sceneKeys() !== registeredSceneKeys) applyHotkeys()
    })

    const safely = (label: string, action: () => void) => (): void => {
      try {
        action()
      } catch (error) {
        logger.warn(`Hotkey ${label} failed`, error)
      }
    }
    const applyHotkeys = (): void => {
      const current = settings.get()
      registeredSceneKeys = sceneKeys()
      const scenes = library.view().scenes.map(({ id, hotkey }) => ({ id, hotkey }))
      const failed = registerGlobalHotkeys(current.globalHotkeys, current.hotkeys, {
        sfx: (slot) => {
          const pad = library.padForSlot(slot)
          if (pad) safely('sfx', () => playback.triggerSfx(pad.id))()
        },
        pause: safely('pause', () => (playback.snapshot().paused ? playback.resume() : playback.pause())),
        panic: safely('panic', () => playback.panic()),
        next: safely('next', () => playback.next()),
        stop: safely('stop', () => playback.stop()),
        scene: (sceneId) => safely('scene', () => playback.playScene(sceneId))()
      }, scenes)
      if (failed.length > 0) toast({ level: 'error', code: 'hotkeys.conflict', params: { keys: failed.join(', ') } })
    }

    settings.on('changed', (keys) => {
      if (keys.includes('globalHotkeys') || keys.includes('hotkeys')) applyHotkeys()
      if (keys.includes('playback')) playback.applySettings()
      if (keys.includes('appearance') && win) applyTitleBar(win, settings.get().appearance)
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
      'app.setWindowMode': ({ alwaysOnTop }) => {
        const next = settings.update(alwaysOnTop !== undefined ? { alwaysOnTop } : {})
        if (win) applyAlwaysOnTop(win, next.alwaysOnTop)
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
      'sfx.deletePad': ({ id }) => {
        playback.stopSfx(id)
        library.deletePad(id)
      },

      'groups.create': ({ kind, name, itemIds }) => library.createGroup(kind, name, itemIds),
      'groups.rename': ({ id, name }) => library.renameGroup(id, name),
      'groups.delete': ({ id }) => library.deleteGroup(id),
      'groups.reorder': ({ kind, ids }) => library.reorderGroups(kind, ids),
      'groups.setItems': ({ id, add, remove }) => library.setGroupItems(id, add, remove),

      'scenes.create': ({ name, ...patch }) => library.createScene(name, patch),
      'scenes.update': ({ id, ...patch }) => library.updateScene(id, patch),
      'scenes.delete': ({ id }) => library.deleteScene(id),
      'scenes.reorder': ({ ids }) => library.reorderScenes(ids),
      'scenes.pickImage': async ({ id }) => {
        library.getScene(id)
        const options = { properties: ['openFile'] as 'openFile'[], filters: [{ name: 'Images', extensions: [...IMAGE_EXTENSIONS] }] }
        const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
        const file = picked.canceled ? undefined : picked.filePaths[0]
        if (!file) return null
        const name = storeSceneImage(file, library.sceneImagesDir(), id)
        return library.setSceneImage(id, name)
      },
      'scenes.clearImage': ({ id }) => library.setSceneImage(id, null),

      'playback.playTrack': ({ trackId, tabId }) => playback.playTrack(trackId, tabId),
      'playback.playTab': ({ tabId }) => playback.playTab(tabId),
      'playback.playScene': ({ sceneId }) => playback.playScene(sceneId),
      'playback.next': () => playback.next(),
      'playback.seek': ({ positionMs }) => playback.seek(positionMs),
      'playback.stop': () => playback.stop(),
      'playback.pause': () => playback.pause(),
      'playback.resume': () => playback.resume(),
      'playback.panic': () => playback.panic(),
      'playback.toggleAmbience': ({ trackId }) => playback.toggleAmbience(trackId),
      'playback.triggerSfx': ({ padId }) => playback.triggerSfx(padId),
      'playback.stopSfx': ({ padId }) => playback.stopSfx(padId),
      'playback.addToQueue': ({ trackId }) => playback.addToQueue(trackId),
      'playback.removeFromQueue': ({ index }) => playback.removeFromQueue(index),
      'playback.clearQueue': () => playback.clearQueue(),
      'playback.moveInQueue': ({ from, to }) => playback.moveInQueue(from, to),
      'playback.moveUpcoming': ({ from, to }) => playback.moveUpcoming(from, to),
      'playback.removeUpcoming': ({ index }) => playback.removeUpcoming(index),
      'playback.setRepeat': ({ mode }) => playback.setRepeat(mode),
      'playback.playOnRepeat': ({ trackId, tabId }) => playback.playOnRepeat(trackId, tabId),
      'playback.setVolume': ({ bus, value }) => playback.setVolume(bus, value),

      'settings.get': () => settings.get(),
      'settings.update': (patch) => settings.update(patch),

      'library.location': async () => ({
        path: paths.libraryRoot,
        isDefault: samePath(paths.libraryRoot, defaultRoot),
        ...(await measureLibrary(paths.libraryRoot)),
        freeBytes: freeBytes(paths.libraryRoot)
      }),
      'library.pickNewLocation': async () => {
        const options = { properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] }
        const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
        const folder = picked.canceled ? undefined : picked.filePaths[0]
        if (!folder) return null
        const target = targetFor(folder)
        return { path: target, freeBytes: freeBytes(target) }
      },
      'library.moveTo': ({ path }) => moveLibraryTo(path),
      'library.resetLocation': () => moveLibraryTo(defaultRoot),

      'backups.list': () => listBackups(paths),
      'backups.create': () => {
        library.flush()
        settings.flush()
        const info = createBackup(paths, 'manual', app.getVersion())
        if (!info) throw new AppError('backups.nothing')
        return info
      },
      'backups.restore': ({ id }) =>
        replaceDataAndRestart(() => restoreBackup(paths, id, app.getVersion())),
      'data.export': async ({ includeAudio }) => {
        const stamp = new Date().toISOString().slice(0, 10)
        const options = {
          defaultPath: join(app.getPath('documents'), `DND Music ${stamp}.${TRANSFER_EXTENSION}`),
          filters: [{ name: 'DND Music', extensions: [TRANSFER_EXTENSION] }]
        }
        const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
        if (picked.canceled || !picked.filePath) return null
        library.flush()
        await exportSetup(
          picked.filePath,
          { library: library.snapshotData(), settings: settings.get(), appVersion: app.getVersion(), includeAudio },
          { libraryRoot: paths.libraryRoot, filesDir: paths.filesDir, sceneImagesDir: library.sceneImagesDir() },
          (p) => send('transfer.progress', p)
        )
        return picked.filePath
      },
      'data.import': async () => {
        const options = {
          properties: ['openFile'] as 'openFile'[],
          filters: [{ name: 'DND Music', extensions: [TRANSFER_EXTENSION, 'zip'] }]
        }
        const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
        const file = picked.canceled ? undefined : picked.filePaths[0]
        if (!file) return false
        const setup = await readSetup(file)
        const nextLibrary = mergeImportedLibrary(setup.library, library.snapshotData(), setup.manifest.includesAudio)
        const nextSettings = setup.settings ? mergeImportedSettings(setup.settings, settings.get()) : null
        const transferPaths = { libraryRoot: paths.libraryRoot, filesDir: paths.filesDir, sceneImagesDir: library.sceneImagesDir() }
        await replaceDataAndRestart(async () => {
          createBackup(paths, 'import', app.getVersion())
          await extractSetupFiles(file, transferPaths, (p) => send('transfer.progress', p))
          writeFileSync(paths.libraryFile, JSON.stringify(nextLibrary, null, 2), 'utf8')
          if (nextSettings) writeFileSync(paths.settingsFile, JSON.stringify(nextSettings, null, 2), 'utf8')
          send('transfer.progress', { phase: 'done', done: 1, total: 1 })
        })
        return true
      }
    })

    /**
     * Restore and import replace library.json / settings.json on disk. Playback stops (Windows cannot overwrite
     * files in use), both services stop writing so nothing in memory lands on top, then the app restarts.
     */
    let replacing = false
    const replaceDataAndRestart = async (work: () => void | Promise<void>): Promise<void> => {
      if (replacing || moving) throw new AppError('library.moveBusy')
      if (importer.busy) throw new AppError('import.busy')
      replacing = true
      playback.stopAllNow()
      destroyAllSources()
      library.freeze()
      settings.freeze()
      try {
        await work()
      } catch (error) {
        library.unfreeze()
        settings.unfreeze()
        replacing = false
        throw error
      }
      logger.info('Data replaced; restarting')
      setTimeout(() => {
        app.relaunch()
        app.quit()
      }, 800)
    }

    const defaultRoot = paths.defaultLibraryRoot ?? paths.libraryRoot
    let moving = false
    /**
     * Moves the whole library (library.json + files) to `target`, then restarts the app so every service
     * opens the new folder. Playback is stopped first because Windows cannot copy or delete files in use.
     */
    const moveLibraryTo = async (target: string): Promise<void> => {
      if (moving) throw new AppError('library.moveBusy')
      if (importer.busy) throw new AppError('import.busy')
      if (samePath(target, paths.libraryRoot)) throw new AppError('library.sameLocation')
      moving = true
      const progress = (p: LibraryMoveProgress): void => send('library.moveProgress', p)
      const from = paths.libraryRoot
      playback.stopAllNow()
      destroyAllSources()
      library.freeze()
      try {
        await copyLibrary(from, target, progress)
      } catch (error) {
        library.unfreeze()
        moving = false
        progress({ phase: 'error', done: 0, total: 0, bytesDone: 0, bytesTotal: 0, errorCode: isAppError(error) ? error.code : 'library.moveFailed' })
        throw error
      }
      writeLibraryPointer(paths.userData, target, defaultRoot)
      progress({ phase: 'cleanup', done: 0, total: 0, bytesDone: 0, bytesTotal: 0 })
      await removeOldLibrary(from)
      progress({ phase: 'done', done: 0, total: 0, bytesDone: 0, bytesTotal: 0 })
      logger.info(`Library moved from ${from} to ${target}; restarting`)
      setTimeout(() => {
        app.relaunch()
        app.quit()
      }, 1500)
    }

    if (paths.libraryMissing) toast({ level: 'error', code: 'library.locationMissing', params: { path: paths.libraryMissing } })
    for (const issue of [library.loadIssue, settings.loadIssue]) {
      if (!issue) continue
      toast(
        issue.kind === 'salvaged'
          ? { level: 'error', code: 'data.salvaged', params: { count: issue.dropped } }
          : { level: 'error', code: 'data.unreadable' }
      )
    }
    if (updateBackup) {
      // Versions before 2.1 did not record themselves, so the first backup cannot name the old version.
      toast(
        updateBackup.appVersion === 'older'
          ? { level: 'info', code: 'backups.madeOnUpdateOlder' }
          : { level: 'info', code: 'backups.madeOnUpdate', params: { version: updateBackup.appVersion } }
      )
    }

    const initial = settings.get()
    win = createMainWindow(initial.alwaysOnTop, initial.appearance)
    nativeTheme.on('updated', () => {
      if (win && settings.get().appearance.theme === 'system') applyTitleBar(win, settings.get().appearance)
    })
    win.webContents.on('did-finish-load', () => {
      setTimeout(() => {
        rendererReady = true
        for (const t of pendingToasts.splice(0)) send('toast', t)
      }, 1500)
    })

    // Automated smoke test hook: DND_MUSIC_CAPTURE=<png path> renders the UI, saves a screenshot and exits.
    // DND_MUSIC_CAPTURE_CLICK=<data-testid> clicks one element first (for example to skip the setup wizard).
    // <data-testid>@0.4 clicks at 40% of its width instead of the centre (a point on the song position bar).
    // DND_MUSIC_CAPTURE_SCROLL=<data-testid> scrolls one element into view just before the screenshot.
    // DND_MUSIC_CAPTURE_HITTEST=<data-testid,...> checks that a real click at each element's centre reaches it
    // (CAPTURE_CLICK sends events straight to the element, so it cannot see an overlay that swallows clicks).
    // The result is written next to the screenshot as <png>.hits.json.
    const capturePath = process.env.DND_MUSIC_CAPTURE
    if (capturePath) {
      const clicks = (process.env.DND_MUSIC_CAPTURE_CLICK ?? '')
        .split(',')
        .map((spec) => {
          const [id = '', at] = spec.split('@')
          const fraction = Number(at)
          return { id: id.replace(/[^\w-]/g, ''), at: Number.isFinite(fraction) && at ? Math.min(1, Math.max(0, fraction)) : 0.5 }
        })
        .filter((c) => c.id)
      const importPath = process.env.DND_MUSIC_CAPTURE_IMPORT
      // DND_MUSIC_CAPTURE_DRAG=<data-testid>:<dx>:<dy>[:hold] drags that element with real mouse input (a swipe, or a
      // drag onto a tab), after the clicks; "hold" keeps the button down so the screenshot shows the row mid-swipe.
      const drag = (process.env.DND_MUSIC_CAPTURE_DRAG ?? '').split(':')
      const dragId = (drag[0] ?? '').replace(/[^\w-]/g, '')
      win.webContents.once('did-finish-load', () => {
        if (importPath) setTimeout(() => send('import.open', { paths: [importPath] }), 1200 + clicks.length * 400 + 300)
        if (dragId) {
          setTimeout(() => {
            const wc = win?.webContents
            if (!wc) return
            const dx = Number(drag[1]) || 0
            const dy = Number(drag[2]) || 0
            const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
            void (async () => {
              const box = (await wc.executeJavaScript(
                `(() => { const r = document.querySelector('[data-testid="${dragId}"]')?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null })()`
              )) as { x: number; y: number } | null
              if (!box) return
              // Records what the page saw, written next to the screenshot as <png>.drag.json.
              await wc.executeJavaScript(
                `window.__drag = []; for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'dragstart', 'lostpointercapture'])` +
                  ` document.addEventListener(type, (e) => { if (window.__drag.length < 80) window.__drag.push(type + ' ' + Math.round(e.clientX) + ' ' + (e.defaultPrevented ? 'prevented' : '')) }, true)`
              )
              setTimeout(
                () =>
                  void wc
                    .executeJavaScript('JSON.stringify(window.__drag)')
                    .then((log: string) => writeFileSync(`${capturePath}.drag.json`, log))
                    .catch(() => undefined),
                1200
              )
              const x = Math.round(box.x)
              const y = Math.round(box.y)
              wc.sendInputEvent({ type: 'mouseMove', x, y })
              wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
              for (let i = 1; i <= 15; i++) {
                await pause(16)
                wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x + (dx * i) / 15), y: Math.round(y + (dy * i) / 15), modifiers: ['leftbuttondown'] })
              }
              if (drag[3] === 'hold') return
              await pause(60)
              wc.sendInputEvent({ type: 'mouseUp', x: x + dx, y: y + dy, button: 'left', clickCount: 1 })
            })()
          }, 1200 + clicks.length * 400 + 200)
        }
        clicks.forEach(({ id, at }, i) => {
          setTimeout(() => {
            // Radix controls (tabs, menus, checkboxes) react to pointer/mouse down, not only to click.
            void win?.webContents.executeJavaScript(
              `(() => { const el = document.querySelector('[data-testid="${id}"]'); if (!el) return;` +
                ` const r = el.getBoundingClientRect(); const clientX = r.left + r.width * ${at}; const clientY = r.top + r.height / 2;` +
                ` const o = { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', isPrimary: true, clientX, clientY };` +
                ` el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new MouseEvent('mousedown', o));` +
                ` el.dispatchEvent(new PointerEvent('pointerup', o)); el.dispatchEvent(new MouseEvent('mouseup', o)); el.click() })()`
            )
          }, 1200 + i * 400)
        })
        setTimeout(() => {
          // DND_MUSIC_CAPTURE_SCROLL=<data-testid> scrolls that element into view first (inside a long dialog, say).
          const scrollId = (process.env.DND_MUSIC_CAPTURE_SCROLL ?? '').replace(/[^\w-]/g, '')
          const scrolled = scrollId
            ? win?.webContents.executeJavaScript(`document.querySelector('[data-testid="${scrollId}"]')?.scrollIntoView({ block: 'start' })`)
            : Promise.resolve()
          const hitIds = (process.env.DND_MUSIC_CAPTURE_HITTEST ?? '')
            .split(',')
            .map((id) => id.replace(/[^\w-]/g, ''))
            .filter(Boolean)
          // DND_MUSIC_CAPTURE_HOVER=<data-testid> rests the real mouse pointer on that element for the screenshot.
          const hoverId = (process.env.DND_MUSIC_CAPTURE_HOVER ?? '').replace(/[^\w-]/g, '')
          const hover = async (): Promise<void> => {
            const wc = win?.webContents
            if (!wc || !hoverId) return
            const box = (await wc.executeJavaScript(
              `(() => { const r = document.querySelector('[data-testid="${hoverId}"]')?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null })()`
            )) as { x: number; y: number } | null
            if (!box) return
            wc.sendInputEvent({ type: 'mouseMove', x: Math.round(box.x) - 6, y: Math.round(box.y) })
            wc.sendInputEvent({ type: 'mouseMove', x: Math.round(box.x), y: Math.round(box.y) })
            await new Promise((resolve) => setTimeout(resolve, 500))
          }
          void Promise.resolve(scrolled)
            .then(() => new Promise((resolve) => setTimeout(resolve, 300)))
            .then(hover)
            .then(() =>
              hitIds.length === 0
                ? undefined
                : win?.webContents.executeJavaScript(
                    `${JSON.stringify(hitIds)}.map((id) => { const el = document.querySelector('[data-testid="' + id + '"]');` +
                      ` if (!el) return { id, result: 'missing' }; const r = el.getBoundingClientRect();` +
                      ` const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);` +
                      ` return { id, result: top && el.contains(top) ? 'clickable' : 'covered by ' + (top ? top.outerHTML.slice(0, 80) : 'nothing') } })`
                  )
            )
            .then((hits) => hits && writeFileSync(`${capturePath}.hits.json`, JSON.stringify(hits, null, 2)))
            .then(() => win?.capturePage())
            .then((image) => image && writeFileSync(capturePath, image.toPNG()))
            .catch((error: unknown) => logger.error('Capture failed', error))
            .finally(() => app.quit())
          // DND_MUSIC_CAPTURE_DELAY=<ms> waits longer before the screenshot (a slow machine, a long drag).
        }, Number(process.env.DND_MUSIC_CAPTURE_DELAY) || (importPath ? 9000 : 3000))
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
        // Stopping playback and the bot above emits state changes; drop the pushes they scheduled.
        if (stateTimer) clearTimeout(stateTimer)
        if (libraryTimer) clearTimeout(libraryTimer)
        tray?.destroy()
        tray = null
        shutdownDone = true
        app.quit()
      })()
    })
  })
}
