import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { LightningIcon, UploadSimpleIcon, WavesIcon } from '@phosphor-icons/react'
import { MAX_AMBIENCE_LAYERS, type Track } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@renderer/components/ui/empty'
import { ScrollArea, ScrollBar } from '@renderer/components/ui/scroll-area'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { call } from '../lib/api'
import { acceleratorKeys, text } from '../lib/format'
import { attempt, useStore, type SidePanelView } from '../lib/store'
import { Equalizer, IconButton } from './common'
import { SfxBoard } from './SfxBoard'

/** Filter chip: the chosen one is tinted in the accent colour so it reads at a glance. */
const CHIP = 'h-7 rounded-full px-3 text-xs text-muted-foreground data-[state=on]:bg-primary/20 data-[state=on]:font-medium data-[state=on]:text-primary data-[state=on]:ring-1 data-[state=on]:ring-primary/50'
/**
 * Segment of the SFX / Ambience switch: the open side is filled with the accent colour. It is styled on
 * aria-checked as well, because the tooltip around the SFX segment replaces its data-state with its own.
 */
const SEGMENT = cn(
  'h-7 gap-1.5 rounded-full px-3 text-xs text-muted-foreground',
  'data-[state=on]:bg-primary data-[state=on]:font-medium data-[state=on]:text-primary-foreground data-[state=on]:shadow-sm',
  'aria-checked:bg-primary aria-checked:font-medium aria-checked:text-primary-foreground aria-checked:shadow-sm'
)

function AmbiencePad({ track }: { track: Track }) {
  const active = useStore((s) => s.app!.playback.ambience.includes(track.id))
  const paused = useStore((s) => s.app!.playback.paused)
  return (
    <Button
      variant="secondary"
      aria-pressed={active}
      onClick={() => void attempt(call('playback.toggleAmbience', { trackId: track.id }))}
      className={cn(
        'relative h-[var(--pad-h)] w-full flex-col items-start justify-start rounded-2xl px-3 py-2.5 text-left whitespace-normal active:scale-[0.97]',
        active && 'bg-primary text-primary-foreground hover:bg-primary/90'
      )}
    >
      <span className="line-clamp-2 pr-4 text-[0.8125rem] leading-tight font-medium">{track.title}</span>
      {/* In the corner, so a two-line name is never cut off. */}
      <span className="absolute right-2.5 bottom-2">
        {active ? <Equalizer paused={paused} className="text-current" /> : <WavesIcon className="size-3.5 text-muted-foreground" />}
      </span>
    </Button>
  )
}

/** How many sounds of that side are playing; shown on both sides of the switch, readable on or off. */
function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span className="flex size-4 items-center justify-center rounded-full bg-primary text-[0.625rem] font-semibold text-primary-foreground tabular-nums in-aria-checked:bg-primary-foreground in-aria-checked:text-primary in-data-[state=on]:bg-primary-foreground in-data-[state=on]:text-primary">
      {count}
    </span>
  )
}

/**
 * Every ambience loop in the library as on/off pads, so the DM never scrolls past a long song list to reach
 * them. The chips narrow the board to the loops of one tab.
 */
function AmbienceBoard({ columns, header }: { columns?: number | 'auto'; header: ReactNode }) {
  const { t } = useTranslation()
  const tracks = useStore((s) => s.library!.tracks)
  const tabs = useStore((s) => s.library!.tabs)
  const playingCount = useStore((s) => s.app!.playback.ambience.length)
  const configured = useStore((s) => s.settings!.layout.sfxColumns)
  const [filter, setFilter] = useState('all')

  const loops = tracks.filter((x) => x.kind === 'ambience' && !x.hidden)
  const inTab = (tab: (typeof tabs)[number], id: string): boolean => tab.trackIds.includes(id) || tab.ambienceIds.includes(id)
  const tabsWithLoops = tabs.filter((tab) => !tab.hidden && loops.some((loop) => inTab(tab, loop.id)))
  const currentTab = tabsWithLoops.find((tab) => tab.id === filter)
  const shown = currentTab ? loops.filter((loop) => inTab(currentTab, loop.id)) : loops
  const cols = columns ?? configured

  return (
    <section className="flex h-full min-h-0 flex-col" data-testid="ambience-board">
      {header}
      {tabsWithLoops.length > 0 && (
        <ScrollArea className="shrink-0">
          <ToggleGroup
            type="single"
            size="sm"
            spacing={1}
            value={currentTab ? currentTab.id : 'all'}
            onValueChange={(v) => v && setFilter(v)}
            className="px-4 pb-2"
          >
            <ToggleGroupItem value="all" className={CHIP}>
              {t('sfx.categories.all')}
            </ToggleGroupItem>
            {tabsWithLoops.map((tab) => (
              <ToggleGroupItem key={tab.id} value={tab.id} className={CHIP}>
                {text(tab.name)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ScrollBar orientation="horizontal" className="h-1.5" />
        </ScrollArea>
      )}
      <p className="px-4 pb-2 text-[0.6875rem] text-muted-foreground">
        {t('side.ambienceLimit', { count: playingCount, max: MAX_AMBIENCE_LAYERS })}
      </p>
      <ScrollArea className="min-h-0 flex-1">
        {shown.length === 0 ? (
          <Empty className="py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <WavesIcon />
              </EmptyMedia>
              <EmptyDescription>{t('side.ambienceEmpty')}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div
            className="grid gap-[var(--gap)] px-4 pt-1 pb-4"
            style={{ gridTemplateColumns: cols === 'auto' ? 'repeat(auto-fill, minmax(8.5rem, 1fr))' : `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {shown.map((track) => (
              <AmbiencePad key={track.id} track={track} />
            ))}
          </div>
        )}
      </ScrollArea>
    </section>
  )
}

/**
 * The card beside (or under) the playlist: SFX pads or ambience loops, switched at the top. The ambience side
 * shows how many loops are playing, so the DM sees them even while the SFX side is open.
 */
export function SidePanel({ columns }: { columns?: number | 'auto' }) {
  const { t } = useTranslation()
  const view = useStore((s) => s.sidePanel)
  const setView = useStore((s) => s.setSidePanel)
  const playingCount = useStore((s) => s.app!.playback.ambience.length)
  const sfxCount = useStore((s) => s.app!.playback.sfx.length)
  const sfxModifier = useStore((s) => s.settings!.hotkeys.sfxModifier)
  const openDialog = useStore((s) => s.openDialog)

  const header = (
    // A container so the labels drop to icons only when the panel is dragged narrow.
    <div className="@container flex items-center gap-2 px-3 pt-3 pb-2">
      <ToggleGroup
        type="single"
        size="sm"
        // Spaced segments keep their own round ends, so the filled one is a whole pill.
        spacing={0.5}
        value={view}
        onValueChange={(v) => v && setView(v as SidePanelView)}
        aria-label={t('side.switch')}
        className="rounded-full p-0.5 ring-1 ring-foreground/10"
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <ToggleGroupItem value="sfx" data-testid="side-sfx" className={SEGMENT} aria-label={t('side.sfx')}>
              <LightningIcon weight="fill" className="text-primary in-aria-checked:text-current in-data-[state=on]:text-current" />
              <span className="hidden @[13rem]:inline">{t('side.sfx')}</span>
              <CountBadge count={sfxCount} />
            </ToggleGroupItem>
          </TooltipTrigger>
          <TooltipContent className="max-w-64">{t('sfx.slotHintFor', { modifier: acceleratorKeys(sfxModifier).join('+') })}</TooltipContent>
        </Tooltip>
        <ToggleGroupItem value="ambience" data-testid="side-ambience" className={SEGMENT} aria-label={t('side.ambience')}>
          <WavesIcon weight="fill" className="text-primary in-aria-checked:text-current in-data-[state=on]:text-current" />
          <span className="hidden @[13rem]:inline">{t('side.ambience')}</span>
          <CountBadge count={playingCount} />
        </ToggleGroupItem>
      </ToggleGroup>
      <IconButton
        icon={UploadSimpleIcon}
        size="icon-sm"
        label={t('common.import')}
        className="ml-auto"
        onClick={() => openDialog({ type: 'import', paths: [], kind: view === 'sfx' ? 'sfx' : 'ambience', tabId: null })}
      />
    </div>
  )

  return view === 'sfx' ? <SfxBoard columns={columns} header={header} /> : <AmbienceBoard columns={columns} header={header} />
}
