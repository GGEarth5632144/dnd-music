import { useTranslation } from 'react-i18next'
import { Library, Minimize2, Pin, PinOff, Settings, SlidersHorizontal } from 'lucide-react'
import { call } from '../lib/api'
import { cx } from '../lib/format'
import { attempt, refreshSettings, useStore, type View } from '../lib/store'
import { IconButton } from './ui'
import { VoiceControl } from './VoiceControl'

const NAV: { view: View; icon: typeof Library }[] = [
  { view: 'console', icon: SlidersHorizontal },
  { view: 'library', icon: Library },
  { view: 'settings', icon: Settings }
]

export async function setWindowMode(mode: { compact?: boolean; alwaysOnTop?: boolean }): Promise<void> {
  await attempt(call('app.setWindowMode', mode))
  await refreshSettings()
}

export function TopBar() {
  const { t } = useTranslation()
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const settings = useStore((s) => s.settings)!
  const bot = useStore((s) => s.app?.bot)

  return (
    <header className="flex h-14 shrink-0 items-center gap-4 border-b border-line bg-panel px-4">
      <div className="flex items-center gap-2">
        {bot?.info?.avatarUrl ? (
          <img src={bot.info.avatarUrl} alt="" className="size-8 rounded-full" />
        ) : (
          <div className="size-8 rounded-full bg-gold/20" />
        )}
        <div className="leading-tight">
          <div className="text-sm font-semibold">DND Music</div>
          <div className="text-xs text-muted">{bot?.info?.username ?? t(`bot.${bot?.status ?? 'no-token'}`)}</div>
        </div>
      </div>
      <nav className="ml-4 flex items-center gap-1">
        {NAV.map(({ view: v, icon: Icon }) => (
          <button
            key={v}
            type="button"
            data-testid={`nav-${v}`}
            onClick={() => setView(v)}
            className={cx(
              'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors',
              view === v ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'
            )}
          >
            <Icon className="size-4" />
            {t(`nav.${v}`)}
          </button>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <VoiceControl />
        <div className="mx-1 h-6 w-px bg-line" />
        <IconButton
          icon={settings.alwaysOnTop ? PinOff : Pin}
          label={settings.alwaysOnTop ? t('player.unpin') : t('player.pin')}
          active={settings.alwaysOnTop}
          onClick={() => void setWindowMode({ alwaysOnTop: !settings.alwaysOnTop })}
        />
        <IconButton icon={Minimize2} label={t('player.compact')} onClick={() => void setWindowMode({ compact: true })} />
      </div>
    </header>
  )
}
