import { useTranslation } from 'react-i18next'
import { Maximize2, Pin, PinOff } from 'lucide-react'
import { call } from '../lib/api'
import { cx, text } from '../lib/format'
import { tabIcon } from '../lib/icons'
import { attempt, useStore } from '../lib/store'
import { NowPlayingInfo, Transport, VolumeSliders } from './NowPlaying'
import { SfxBoard } from './SfxBoard'
import { setWindowMode } from './TopBar'
import { IconButton } from './ui'
import { VoiceControl } from './VoiceControl'

/** Small always-on-top friendly layout: one click plays a whole tab, plus SFX and transport. */
export function CompactConsole() {
  const { t } = useTranslation()
  const tabs = useStore((s) => s.library!.tabs)
  const lang = useStore((s) => s.app!.language)
  const activeTabId = useStore((s) => s.app!.playback.activeTabId)
  const alwaysOnTop = useStore((s) => s.settings!.alwaysOnTop)

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-line bg-panel px-3 py-2">
        <VoiceControl compact />
        <div className="ml-auto flex items-center">
          <IconButton
            icon={alwaysOnTop ? PinOff : Pin}
            label={alwaysOnTop ? t('player.unpin') : t('player.pin')}
            active={alwaysOnTop}
            onClick={() => void setWindowMode({ alwaysOnTop: !alwaysOnTop })}
          />
          <IconButton icon={Maximize2} label={t('player.expand')} onClick={() => void setWindowMode({ compact: false })} />
        </div>
      </header>
      <div className="grid grid-cols-3 gap-2 border-b border-line p-3">
        {tabs
          .filter((tab) => !tab.hidden)
          .map((tab) => {
            const Icon = tabIcon(tab.icon)
            const active = tab.id === activeTabId
            return (
              <button
                key={tab.id}
                type="button"
                title={t('tabs.playTab')}
                onClick={() => void attempt(call('playback.playTab', { tabId: tab.id }))}
                className={cx(
                  'flex items-center gap-2 rounded-lg border px-2 py-2 text-left text-xs transition-colors',
                  active ? 'border-gold bg-gold/15 text-gold' : 'border-line bg-panel-2 hover:border-gold/50'
                )}
              >
                <Icon className="size-4 shrink-0" style={{ color: tab.color }} />
                <span className="truncate">{text(tab.name, lang)}</span>
              </button>
            )
          })}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <SfxBoard compact />
      </div>
      <footer className="space-y-2 border-t border-line bg-panel p-3">
        <NowPlayingInfo />
        <div className="flex items-center justify-between gap-2">
          <Transport />
          <VolumeSliders buses={['master', 'music']} />
        </div>
      </footer>
    </div>
  )
}
