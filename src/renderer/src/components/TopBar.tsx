import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { ArrowsInSimpleIcon, BooksIcon, GearSixIcon, PushPinIcon, RobotIcon, SlidersHorizontalIcon, type Icon } from '@phosphor-icons/react'
import { Separator } from '@renderer/components/ui/separator'
import { Tabs, TabsList, TabsTrigger } from '@renderer/components/ui/tabs'
import { call } from '../lib/api'
import { attempt, refreshSettings, useStore, type View } from '../lib/store'
import { SlidingIndicator } from '../lib/motion'
import { IconButton } from './common'
import { VoiceControl } from './VoiceControl'

const NAV: { view: View; icon: Icon }[] = [
  { view: 'console', icon: SlidersHorizontalIcon },
  { view: 'library', icon: BooksIcon },
  { view: 'settings', icon: GearSixIcon }
]

/** Width kept free on the right for the native minimise / maximise / close buttons (titleBarOverlay). */
export const WINDOW_CONTROLS_SPACE = 'pr-[148px]'

export async function setWindowMode(mode: { compact?: boolean; alwaysOnTop?: boolean }): Promise<void> {
  await attempt(call('app.setWindowMode', mode))
  await refreshSettings()
}

const STATUS_DOT: Record<string, string> = {
  online: 'bg-success',
  connecting: 'bg-warning animate-pulse',
  error: 'bg-destructive',
  'no-token': 'bg-muted-foreground/50'
}

export function BotBadge() {
  const { t } = useTranslation()
  const bot = useStore((s) => s.app!.bot)
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <div className="relative shrink-0">
        {bot.info?.avatarUrl ? (
          <img src={bot.info.avatarUrl} alt="" className="size-7 rounded-full" />
        ) : (
          <div className="flex size-7 items-center justify-center rounded-full bg-secondary text-muted-foreground">
            <RobotIcon className="size-4" />
          </div>
        )}
        <span className={cn('absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background', STATUS_DOT[bot.status])} />
      </div>
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[0.8125rem] font-semibold">{bot.info?.username ?? 'DND Music'}</div>
        <div className="truncate text-[0.6875rem] text-muted-foreground">{t(`bot.${bot.status}`)}</div>
      </div>
    </div>
  )
}

export function TopBar() {
  const { t } = useTranslation()
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const alwaysOnTop = useStore((s) => s.settings!.alwaysOnTop)
  const listRef = useRef<HTMLDivElement>(null)
  const current = view === 'licenses' ? 'settings' : view

  return (
    <header className={cn('app-drag grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 pl-4', WINDOW_CONTROLS_SPACE)}>
      <BotBadge />
      <Tabs value={current} onValueChange={(v) => setView(v as View)}>
        <TabsList ref={listRef} className="relative h-8">
          <SlidingIndicator
            containerRef={listRef}
            watch={[current]}
            className="rounded-full bg-background shadow-xs dark:bg-input/30 dark:ring-1 dark:ring-input"
          />
          {NAV.map(({ view: v, icon: NavIcon }) => (
            <TabsTrigger
              key={v}
              value={v}
              data-testid={`nav-${v}`}
              // The sliding highlight behind the triggers marks the open page.
              className="relative z-10 px-3.5 text-[0.8125rem] data-active:bg-transparent dark:data-active:border-transparent dark:data-active:bg-transparent"
            >
              <NavIcon weight={view === v ? 'fill' : undefined} />
              {t(`nav.${v}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="flex min-w-0 items-center justify-end gap-1">
        <VoiceControl />
        <Separator orientation="vertical" className="mx-1.5 h-5!" />
        <IconButton
          icon={PushPinIcon}
          size="icon-sm"
          label={alwaysOnTop ? t('player.unpin') : t('player.pin')}
          active={alwaysOnTop}
          onClick={() => void setWindowMode({ alwaysOnTop: !alwaysOnTop })}
        />
        <IconButton icon={ArrowsInSimpleIcon} size="icon-sm" label={t('player.compact')} onClick={() => void setWindowMode({ compact: true })} />
      </div>
    </header>
  )
}
