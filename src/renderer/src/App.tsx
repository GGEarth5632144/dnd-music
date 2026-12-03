import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { IconContext } from '@phosphor-icons/react'
import { Spinner } from '@renderer/components/ui/spinner'
import { Toaster } from '@renderer/components/ui/sonner'
import { TooltipProvider } from '@renderer/components/ui/tooltip'
import { call, subscribe } from './lib/api'
import { useAppearance } from './lib/appearance'
import i18n from './lib/i18n'
import { useEnterAnimation } from './lib/motion'
import { attempt, useStore, type View } from './lib/store'
import { TopBar } from './components/TopBar'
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

const VIEW_ORDER: readonly View[] = ['console', 'library', 'settings', 'licenses']

/** The page area: a new page slides in from the side the top bar's highlight moved to. */
function Main({ children }: { children: ReactNode }) {
  const view = useStore((s) => s.view)
  const ref = useRef<HTMLElement>(null)
  useEnterAnimation(ref, view, VIEW_ORDER)
  return (
    <main ref={ref} className="min-h-0 flex-1">
      {children}
    </main>
  )
}

export function App() {
  const app = useStore((s) => s.app)
  const library = useStore((s) => s.library)
  const settings = useStore((s) => s.settings)
  const view = useStore((s) => s.view)
  const wizardOpen = useStore((s) => s.setupOpen)
  const setWizardOpen = useStore((s) => s.setSetupOpen)
  const autoOpened = useRef(false)
  const [gateDone, setGateDone] = useState(false)
  const finishGate = useCallback(() => setGateDone(true), [])
  const theme = useAppearance(settings?.appearance)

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
      const keys = state.settings?.hotkeys
      if (state.dialog || isTyping(e.target) || e.ctrlKey || e.altKey || e.metaKey) return
      if (keys?.numberKeys !== false && /^[1-9]$/.test(e.key)) {
        const pad = state.library?.sfxPads.find((p) => p.slot === Number(e.key) && !p.hidden)
        if (pad) void attempt(call('playback.triggerSfx', { padId: pad.id }))
      } else if (keys?.spaceToPause !== false && e.key === ' ' && !(e.target as HTMLElement | null)?.closest('button,[role="button"]')) {
        e.preventDefault()
        void attempt(call(state.app?.playback.paused ? 'playback.resume' : 'playback.pause'))
      } else if (e.key === 'Escape' && e.shiftKey) {
        void attempt(call('playback.panic'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [wizardOpen, gateDone])

  const toaster = <Toaster theme={theme} position="bottom-right" offset={{ bottom: 104, right: 20 }} />

  if (!app || !library || !settings) {
    return (
      <div className="app-drag flex h-full items-center justify-center text-muted-foreground">
        <Spinner className="size-6" />
      </div>
    )
  }

  return (
    <IconContext.Provider value={{ weight: settings.appearance.iconWeight }}>
      <TooltipProvider delayDuration={500} skipDelayDuration={200}>
        {!gateDone ? (
          <UpdateGate onDone={finishGate} />
        ) : wizardOpen ? (
          <Setup onDone={() => setWizardOpen(false)} />
        ) : (
          <div className="flex h-full flex-col">
            {settings.compact ? (
              <CompactConsole />
            ) : (
              <>
                <TopBar />
                <Main>
                  {view === 'console' && <Console />}
                  {view === 'library' && <LibraryPage />}
                  {view === 'settings' && <SettingsPage onChangeToken={() => setWizardOpen(true)} />}
                  {view === 'licenses' && <LicensesPage />}
                </Main>
              </>
            )}
            <Dialogs />
            <DropOverlay />
          </div>
        )}
        {toaster}
      </TooltipProvider>
    </IconContext.Provider>
  )
}
