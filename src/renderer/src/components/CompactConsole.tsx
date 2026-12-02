import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { ArrowsOutSimpleIcon, PushPinIcon } from '@phosphor-icons/react'
import { Button } from '@renderer/components/ui/button'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { tabIcon } from '../lib/icons'
import { attempt, useStore } from '../lib/store'
import { Equalizer, IconButton } from './common'
import { BusSlider, MixerPopover, NowPlayingInfo, PanicButton, PlaybackProgress, Transport } from './NowPlaying'
import { SceneBar } from './SceneBar'
import { SidePanel } from './SidePanel'
import { WINDOW_CONTROLS_SPACE, setWindowMode } from './TopBar'
import { VoiceControl } from './VoiceControl'

/** Small always-on-top friendly layout: one click plays a whole tab, plus SFX and transport. */
export function CompactConsole() {
  const { t } = useTranslation()
  const tabs = useStore((s) => s.library!.tabs)
  const lang = useStore((s) => s.app!.language)
  const { activeTabId, paused } = useStore((s) => s.app!.playback)
  const alwaysOnTop = useStore((s) => s.settings!.alwaysOnTop)
  const showScenes = useStore((s) => s.settings!.layout.showScenes)

  return (
    <div className="flex h-full flex-col">
      <header className={cn('app-drag flex h-12 shrink-0 items-center gap-1 pl-3', WINDOW_CONTROLS_SPACE)}>
        <VoiceControl compact />
        <div className="ml-auto flex items-center">
          <IconButton
            icon={PushPinIcon}
            size="icon-sm"
            label={alwaysOnTop ? t('player.unpin') : t('player.pin')}
            active={alwaysOnTop}
            onClick={() => void setWindowMode({ alwaysOnTop: !alwaysOnTop })}
          />
          <IconButton icon={ArrowsOutSimpleIcon} size="icon-sm" label={t('player.expand')} onClick={() => void setWindowMode({ compact: false })} />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2 px-2 pb-2">
        {showScenes && <SceneBar compact />}
        <div className="grid shrink-0 grid-cols-3 gap-1.5 rounded-3xl bg-card p-2 ring-1 ring-foreground/5">
          {tabs
            .filter((tab) => !tab.hidden)
            .map((tab) => {
              const TabIcon = tabIcon(tab.icon)
              const active = tab.id === activeTabId
              return (
                <Button
                  key={tab.id}
                  variant={active ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => void attempt(call('playback.playTab', { tabId: tab.id }))}
                  className="justify-start gap-2 rounded-xl px-2.5 text-xs"
                >
                  <TabIcon weight={active ? 'fill' : undefined} />
                  <span className="truncate">{text(tab.name, lang)}</span>
                  {active && <Equalizer paused={paused} className="ml-auto text-current" />}
                </Button>
              )
            })}
        </div>

        <div className="min-h-0 flex-1 overflow-hidden rounded-3xl bg-card ring-1 ring-foreground/5">
          <SidePanel columns={3} />
        </div>

        <footer className="shrink-0 space-y-2.5 rounded-3xl bg-card p-3 ring-1 ring-foreground/5">
          <NowPlayingInfo />
          <PlaybackProgress />
          <div className="flex items-center justify-between gap-2">
            <Transport />
            <div className="flex items-center gap-1">
              <BusSlider bus="master" className="w-24" />
              <MixerPopover />
              <PanicButton size="icon-sm" />
            </div>
          </div>
        </footer>
      </div>
    </div>
  )
}
