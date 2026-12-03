import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import {
  FolderSimpleIcon,
  HeartBreakIcon,
  HeartIcon,
  LightningIcon,
  PencilSimpleIcon,
  SpeakerSimpleSlashIcon,
  TrashIcon,
  UploadSimpleIcon,
  WavesIcon
} from '@phosphor-icons/react'
import type { Track } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renderer/components/ui/context-menu'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@renderer/components/ui/empty'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { call } from '../lib/api'
import { acceleratorKeys } from '../lib/format'
import { SlidingIndicator, useEnterAnimation } from '../lib/motion'
import { attempt, useStore, type SidePanelView } from '../lib/store'
import { ContextActions, Equalizer, IconButton } from './common'
import { AddToGroup, FavoriteMark, FavoritesEmpty, GroupBar, useBoardGroup } from './GroupBar'
import { padGrid, SfxBoard } from './SfxBoard'
import { confirmDeleteTrack, toggleFavorite } from './TrackRow'

const VIEWS: readonly SidePanelView[] = ['sfx', 'ambience']

/**
 * Segment of the SFX / Ambience switch. The accent-coloured pill that marks the open side slides behind the
 * segments, so the segment itself stays clear and only its text turns light. Styled on aria-checked as well,
 * because the tooltip around the SFX segment replaces its data-state with its own.
 */
const SEGMENT = cn(
  'pop relative z-10 h-7 gap-1.5 rounded-full px-3 text-xs text-muted-foreground hover:bg-transparent hover:text-foreground',
  'data-[state=on]:bg-transparent data-[state=on]:font-medium data-[state=on]:text-primary-foreground',
  'aria-checked:bg-transparent aria-checked:font-medium aria-checked:text-primary-foreground hover:aria-checked:bg-transparent'
)

function AmbiencePad({ track }: { track: Track }) {
  const { t } = useTranslation()
  const active = useStore((s) => s.app!.playback.ambience.includes(track.id))
  const paused = useStore((s) => s.app!.playback.paused)
  const openDialog = useStore((s) => s.openDialog)
  const toggle = (): void => void attempt(call('playback.toggleAmbience', { trackId: track.id }))

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Button
          variant="secondary"
          aria-pressed={active}
          onClick={toggle}
          className={cn(
            'relative h-[var(--pad-h)] w-full flex-col items-start justify-start rounded-2xl px-3 py-2.5 text-left whitespace-normal active:scale-[0.97]',
            active && 'bg-primary text-primary-foreground hover:bg-primary/90'
          )}
        >
          <span className="line-clamp-2 pr-5 text-[0.8125rem] leading-tight font-medium">{track.title}</span>
          {track.favorite && <FavoriteMark lit={active} />}
          {/* In the corner, so a two-line name is never cut off. */}
          <span className="absolute right-2.5 bottom-2">
            {active ? <Equalizer paused={paused} className="text-current" /> : <WavesIcon className="size-3.5 text-muted-foreground" />}
          </span>
        </Button>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <ContextActions
          items={[
            { label: active ? t('side.turnOff') : t('side.turnOn'), icon: WavesIcon, onSelect: toggle },
            { label: t('tracks.edit'), icon: PencilSimpleIcon, onSelect: () => openDialog({ type: 'track', trackId: track.id }) },
            {
              label: track.favorite ? t('queue.unfavorite') : t('queue.favorite'),
              icon: track.favorite ? HeartBreakIcon : HeartIcon,
              onSelect: () => toggleFavorite(track)
            },
            {
              label: t('groups.manage'),
              icon: FolderSimpleIcon,
              onSelect: () => openDialog({ type: 'groups', kind: 'ambience', itemId: track.id })
            },
            { label: t('common.delete'), icon: TrashIcon, destructive: true, separator: true, onSelect: () => confirmDeleteTrack(track, t) }
          ]}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * Every ambience loop in the library as on/off pads, so the DM never scrolls past a long song list to reach
 * them. Any number can play at once; the groups narrow the board.
 */
function AmbienceBoard({ columns }: { columns?: number | 'auto' }) {
  const { t } = useTranslation()
  const tracks = useStore((s) => s.library!.tracks)
  const playing = useStore((s) => s.app!.playback.ambience)
  const configured = useStore((s) => s.settings!.layout.sfxColumns)
  const { current, favorites } = useBoardGroup('ambience')

  const loops = tracks.filter((x) => x.kind === 'ambience' && !x.hidden)
  const shown = current
    ? current.itemIds.map((id) => loops.find((x) => x.id === id)).filter((x): x is Track => !!x)
    : favorites
      ? loops.filter((x) => x.favorite)
      : loops

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="ambience-board">
      <GroupBar kind="ambience" />
      <div className="flex min-h-6 items-center gap-2 px-4 pb-2 text-[0.6875rem] text-muted-foreground">
        {playing.length > 0 ? (
          <>
            <span className="font-medium text-foreground tabular-nums">{t('side.ambiencePlaying', { count: playing.length })}</span>
            <Button
              variant="ghost"
              size="xs"
              className="-my-1 ml-auto h-6 gap-1 rounded-full px-2 text-[0.6875rem] text-muted-foreground"
              onClick={() => {
                for (const trackId of playing) void attempt(call('playback.toggleAmbience', { trackId }))
              }}
            >
              <SpeakerSimpleSlashIcon />
              {t('side.allOff')}
            </Button>
          </>
        ) : (
          <span>{t('side.ambienceHint')}</span>
        )}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {shown.length === 0 && current ? (
          <AddToGroup kind="ambience" groupId={current.id} empty />
        ) : shown.length === 0 && favorites ? (
          <FavoritesEmpty />
        ) : shown.length === 0 ? (
          <Empty className="py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <WavesIcon />
              </EmptyMedia>
              <EmptyDescription>{t('side.ambienceEmpty')}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid gap-[var(--gap)] px-4 pt-0.5 pb-4" style={padGrid(columns ?? configured)}>
            {shown.map((track) => (
              <AmbiencePad key={track.id} track={track} />
            ))}
            {current && <AddToGroup kind="ambience" groupId={current.id} />}
          </div>
        )}
      </ScrollArea>
    </div>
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
 * The card beside (or under) the playlist: SFX pads or ambience loops, switched at the top. Both sides of the
 * switch show how many of their sounds are playing, so the DM sees them while the other side is open.
 */
export function SidePanel({ columns }: { columns?: number | 'auto' }) {
  const { t } = useTranslation()
  const view = useStore((s) => s.sidePanel)
  const setView = useStore((s) => s.setSidePanel)
  const ambienceCount = useStore((s) => s.app!.playback.ambience.length)
  const sfxCount = useStore((s) => new Set([...s.app!.playback.sfx, ...s.app!.playback.sfxRepeating]).size)
  const sfxModifier = useStore((s) => s.settings!.hotkeys.sfxModifier)
  const openDialog = useStore((s) => s.openDialog)
  const switchRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  // The board slides in from the side the highlight moved to.
  useEnterAnimation(bodyRef, view, VIEWS)

  return (
    <section className="flex h-full min-h-0 flex-col">
      {/* A container so the labels drop to icons only when the panel is dragged narrow. */}
      <div className="@container flex items-center gap-2 px-4 pt-4 pb-3">
        <ToggleGroup
          ref={switchRef}
          type="single"
          size="sm"
          spacing={1}
          value={view}
          onValueChange={(v) => v && setView(v as SidePanelView)}
          aria-label={t('side.switch')}
          className="relative rounded-full bg-muted/60 p-1 ring-1 ring-foreground/5"
        >
          <SlidingIndicator containerRef={switchRef} watch={[view]} className="rounded-full bg-primary shadow-sm" />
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
            <CountBadge count={ambienceCount} />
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
      <div ref={bodyRef} className="flex min-h-0 flex-1 flex-col">
        {view === 'sfx' ? <SfxBoard columns={columns} /> : <AmbienceBoard columns={columns} />}
      </div>
    </section>
  )
}
