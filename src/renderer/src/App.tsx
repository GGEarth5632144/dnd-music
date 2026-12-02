import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LoaderCircle } from 'lucide-react'
import { call, subscribe } from './lib/api'
import i18n from './lib/i18n'
import { attempt, useStore } from './lib/store'
import { TopBar } from './components/TopBar'
import { Toasts } from './components/Toasts'
import { Dialogs } from './components/Dialogs'
import { DropOverlay } from './components/DropOverlay'
import { CompactConsole } from './components/CompactConsole'
import { Console } from './pages/Console'
import { LibraryPage } from './pages/Library'
import { SettingsPage } from './pages/Settings'
import { LicensesPage } from './pages/Licenses'
import { Setup } from './pages/Setup'
import { UpdateGate } from './pages/UpdateGate'

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

export function App() {
  const { t } = useTranslation()
  const app = useStore((s) => s.app)
  const library = useStore((s) => s.library)
  const settings = useStore((s) => s.settings)
  const view = useStore((s) => s.view)
  const wizardOpen = useStore((s) => s.setupOpen)
  const setWizardOpen = useStore((s) => s.setSetupOpen)
  const autoOpened = useRef(false)
  const [gateDone, setGateDone] = useState(false)
  const finishGate = useCallback(() => setGateDone(true), [])

  useEffect(() => {
    const { setApp, setLibrary, setSettings, pushToast, setImportProgress } = useStore.getState()
    void Promise.all([call('app.getState'), call('library.get'), call('settings.get')]).then(([a, l, s]) => {
      setApp(a)
      setLibrary(l)
      setSettings(s)
    })
    const offs = [
      subscribe('state', setApp),
      subscribe('library', setLibrary),
      subscribe('toast', (toast) => pushToast(toast)),
      subscribe('import.progress', setImportProgress),
      subscribe('import.open', ({ paths }) => useStore.getState().openDialog({ type: 'import', paths, kind: 'music', tabId: null }))
    ]
    return () => offs.forEach((off) => off())
  }, [])

  useEffect(() => {
    if (!app) return
    if (i18n.language !== app.language) void i18n.changeLanguage(app.language)
    document.documentElement.lang = app.language
  }, [app?.language])

  // Open the setup wizard automatically once per launch when no bot is configured;
  // after "skip" it stays closed and the top bar offers a button to come back.
  useEffect(() => {
    if (app?.bot.status === 'no-token' && !autoOpened.current) {
      autoOpened.current = true
      setWizardOpen(true)
    }
  }, [app?.bot.status, setWizardOpen])

  // In-app shortcuts: number keys fire SFX quick slots, Space pauses, Shift+Esc is the panic button.
  useEffect(() => {
    if (wizardOpen || !gateDone) return
    const onKey = (e: KeyboardEvent): void => {
      const state = useStore.getState()
      if (state.dialog || isTyping(e.target) || e.ctrlKey || e.altKey || e.metaKey) return
      if (/^[1-9]$/.test(e.key)) {
        const pad = state.library?.sfxPads.find((p) => p.slot === Number(e.key) && !p.hidden)
        if (pad) void attempt(call('playback.triggerSfx', { padId: pad.id }))
      } else if (e.key === ' ') {
        e.preventDefault()
        void attempt(call(state.app?.playback.paused ? 'playback.resume' : 'playback.pause'))
      } else if (e.key === 'Escape' && e.shiftKey) {
        void attempt(call('playback.panic'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [wizardOpen, gateDone])

  if (!app || !library || !settings) {
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <LoaderCircle className="size-6 animate-spin" />
      </div>
    )
  }

  if (!gateDone) {
    return (
      <>
        <UpdateGate onDone={finishGate} />
        <Toasts />
      </>
    )
  }

  if (wizardOpen) {
    return (
      <>
        <Setup onDone={() => setWizardOpen(false)} />
        <Toasts />
      </>
    )
  }

  return (
    <div className="flex h-full flex-col" aria-label={t('nav.console')}>
      {settings.compact ? (
        <CompactConsole />
      ) : (
        <>
          <TopBar />
          <div className="min-h-0 flex-1">
            {view === 'console' && <Console />}
            {view === 'library' && <LibraryPage />}
            {view === 'settings' && <SettingsPage onChangeToken={() => setWizardOpen(true)} />}
            {view === 'licenses' && <LicensesPage />}
          </div>
        </>
      )}
      <Dialogs />
      <DropOverlay />
      <Toasts />
    </div>
  )
}
