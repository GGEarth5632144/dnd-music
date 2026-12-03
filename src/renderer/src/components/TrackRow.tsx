import type { TFunction } from 'i18next'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import {
  ArrowsLeftRightIcon,
  DotsThreeIcon,
  EyeSlashIcon,
  HeadphonesIcon,
  HeartBreakIcon,
  HeartIcon,
  PencilSimpleIcon,
  PlayIcon,
  QueueIcon,
  RepeatOnceIcon,
  StarIcon,
  TrashIcon,
  WavesIcon,
  XIcon
} from '@phosphor-icons/react'
import type { Tab, Track } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renderer/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@renderer/components/ui/dropdown-menu'
import { Switch } from '@renderer/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { call } from '../lib/api'
import { formatDuration } from '../lib/format'
import { togglePreview } from '../lib/preview'
import { SWIPE_COMMIT_PX, useSwipe } from '../lib/swipe'
import { TRACK_DRAG_TYPE, attempt, succeeded, useStore, type TrackDragPayload } from '../lib/store'
import { ContextActions, DropdownActions, Equalizer, IconButton, type MenuAction } from './common'

export function confirmDeleteTrack(track: Track, t: TFunction): void {
  const builtin = track.source === 'builtin'
  useStore.getState().openDialog({
    type: 'confirm',
    danger: true,
    confirmLabel: builtin ? t('common.hide') : t('common.delete'),
    message: builtin ? t('tracks.hideConfirm', { title: track.title }) : t('tracks.deleteConfirm', { title: track.title }),
    onConfirm: () => void attempt(call('library.deleteTrack', { id: track.id }))
  })
}

export function removeFromTabWithUndo(tab: Tab, track: Track, undoLabel: string): void {
  void attempt(call('tabs.removeTrack', { tabId: tab.id, trackId: track.id })).then(() => {
    useStore
      .getState()
      .pushToast(
        { level: 'info', code: 'ui.tabs.removedFromTab', params: { title: track.title } },
        { label: undoLabel, run: () => void attempt(call('tabs.addTracks', { tabId: tab.id, trackIds: [track.id] })) }
      )
  })
}

export function addToQueue(track: Track): void {
  // With nothing playing the song simply starts, which needs no message.
  const idle = !useStore.getState().app?.playback.music
  void succeeded(call('playback.addToQueue', { trackId: track.id })).then(
    (ok) => ok && !idle && useStore.getState().pushToast({ level: 'info', code: 'ui.queue.added', params: { title: track.title } })
  )
}

export function toggleFavorite(track: Track): void {
  const favorite = !track.favorite
  void succeeded(call('library.updateTrack', { id: track.id, favorite })).then(
    (ok) =>
      ok &&
      useStore.getState().pushToast({ level: 'info', code: favorite ? 'ui.queue.favorited' : 'ui.queue.unfavorited', params: { title: track.title } })
  )
}

function trackActions(track: Track, tab: Tab | null, t: TFunction): MenuAction[] {
  const { openDialog } = useStore.getState()
  const isDefault = !!tab && tab.ambienceIds.includes(track.id)
  const items: MenuAction[] = []
  if (track.kind === 'music') {
    items.push(
      { label: t('queue.add'), icon: QueueIcon, onSelect: () => addToQueue(track) },
      {
        label: t('queue.playOnRepeat'),
        icon: RepeatOnceIcon,
        onSelect: () => void attempt(call('playback.playOnRepeat', { trackId: track.id, tabId: tab?.id ?? null }))
      }
    )
  }
  items.push(
    {
      label: track.favorite ? t('queue.unfavorite') : t('queue.favorite'),
      icon: track.favorite ? HeartBreakIcon : HeartIcon,
      onSelect: () => toggleFavorite(track)
    },
    {
      label: t('common.edit'),
      icon: PencilSimpleIcon,
      separator: true,
      onSelect: () => openDialog({ type: 'track', trackId: track.id })
    },
    {
      label: t('move.menu'),
      icon: ArrowsLeftRightIcon,
      onSelect: () => openDialog({ type: 'move', trackIds: [track.id], fromTabId: tab?.id ?? null })
    }
  )
  if (tab && track.kind === 'ambience') {
    items.push({
      label: isDefault ? t('tabs.unsetDefault') : t('tabs.setDefault'),
      icon: StarIcon,
      onSelect: () =>
        void attempt(
          call('tabs.update', {
            id: tab.id,
            ambienceIds: isDefault ? tab.ambienceIds.filter((id) => id !== track.id) : [...tab.ambienceIds, track.id]
          })
        )
    })
  }
  if (tab) {
    items.push({ label: t('tabs.removeFromTab'), icon: XIcon, separator: true, onSelect: () => removeFromTabWithUndo(tab, track, t('common.undo')) })
  }
  items.push({
    label: track.source === 'builtin' ? t('common.hide') : t('common.delete'),
    icon: track.source === 'builtin' ? EyeSlashIcon : TrashIcon,
    destructive: true,
    separator: !tab,
    onSelect: () => confirmDeleteTrack(track, t)
  })
  return items
}

/** What a swipe reveals behind the row: the action, growing to full strength once letting go would do it. */
function SwipeAction({
  side,
  width,
  icon: Icon,
  label,
  className
}: {
  side: 'left' | 'right'
  width: number
  icon: typeof HeartIcon
  label: string
  className: string
}) {
  if (width <= 0) return null
  const ready = width >= SWIPE_COMMIT_PX
  return (
    <div
      aria-hidden
      className={cn(
        'absolute inset-y-0 flex items-center gap-2 overflow-hidden px-4 text-xs font-medium whitespace-nowrap',
        side === 'left' ? 'left-0 rounded-l-xl' : 'right-0 flex-row-reverse rounded-r-xl',
        className
      )}
      style={{ width }}
    >
      <Icon weight={ready ? 'fill' : 'bold'} className={cn('size-4 shrink-0 transition-transform duration-150', ready && 'scale-125')} />
      <span className={cn('transition-opacity duration-150', width > 110 ? 'opacity-100' : 'opacity-0')}>{label}</span>
    </div>
  )
}

/**
 * One music or ambience row, laid out like Apple Music: number (play on hover, bars while playing), title and tags,
 * then duration and actions. Ambience rows end in a switch because they are loops you turn on and off.
 * Double-click plays, right-click opens the same menu as the "..." button, and rows can be dragged onto a tab chip.
 * Swipe a song right to add it to the queue, or left to favourite it (mouse, touch or touchpad).
 */
export function TrackRow({ track, tab }: { track: Track; tab: Tab | null }) {
  const { t } = useTranslation()
  const playback = useStore((s) => s.app!.playback)
  const previewing = useStore((s) => s.previewTrackId === track.id)
  const showTags = useStore((s) => s.settings!.layout.showTags)

  const isAmbience = track.kind === 'ambience'
  const isPlaying = isAmbience ? playback.ambience.includes(track.id) : playback.music?.trackId === track.id
  const isDefault = !!tab && tab.ambienceIds.includes(track.id)
  const items = trackActions(track, tab, t)
  const rowRef = useRef<HTMLDivElement>(null)
  const swipe = useSwipe(rowRef, {
    onRight: isAmbience ? undefined : () => addToQueue(track),
    onLeft: () => toggleFavorite(track)
  })

  const play = (): void => {
    if (isAmbience) void attempt(call('playback.toggleAmbience', { trackId: track.id }))
    else void attempt(call('playback.playTrack', { trackId: track.id, tabId: tab?.id ?? null }))
  }

  return (
    <div className="relative">
      <SwipeAction side="left" width={swipe.offset} icon={QueueIcon} label={t('queue.swipeQueue')} className="bg-primary text-primary-foreground" />
      <SwipeAction
        side="right"
        width={-swipe.offset}
        icon={track.favorite ? HeartBreakIcon : HeartIcon}
        label={track.favorite ? t('queue.swipeUnfavorite') : t('queue.swipeFavorite')}
        className="bg-rose-500 text-white"
      />
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            ref={rowRef}
            draggable
            data-testid={`track-${track.id.replace(/[^\w-]/g, '-')}`}
            {...swipe.handlers}
            onDragStart={(e) => {
              // A mouse drag that starts sideways is a swipe; up or down it is a drag onto a tab.
              if (swipe.claimDrag(e)) return
              const payload: TrackDragPayload = { trackIds: [track.id], fromTabId: tab?.id ?? null }
              e.dataTransfer.setData(TRACK_DRAG_TYPE, JSON.stringify(payload))
              e.dataTransfer.effectAllowed = 'copyMove'
            }}
            onDoubleClick={play}
            style={{
              transform: swipe.offset ? `translateX(${swipe.offset}px)` : undefined,
              transition: swipe.dragging ? 'none' : 'transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1), background-color 150ms'
            }}
            className={cn(
              // pan-y: a sideways touch moves the row instead of being taken by the browser.
              'group/row relative flex min-h-[var(--row-h)] touch-pan-y items-center gap-3 rounded-xl px-2 transition-colors hover:bg-secondary data-[state=open]:bg-secondary',
              isPlaying && 'bg-primary/10 hover:bg-primary/15',
              swipe.offset !== 0 && 'bg-card hover:bg-card'
            )}
          >
            {/* A fixed slot: the play button (on hover) and the equalizer (while playing) appear in it without moving the title. */}
            <div className="relative flex size-8 shrink-0 items-center justify-center">
              {isAmbience ? (
                isPlaying ? (
                  <Equalizer paused={playback.paused} />
                ) : (
                  <WavesIcon className="size-4 text-muted-foreground" />
                )
              ) : (
                <>
                  {isPlaying && (
                    <span className="flex group-hover/row:invisible">
                      <Equalizer paused={playback.paused} />
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('common.play')}
                    onClick={play}
                    className="invisible absolute inset-0 m-auto rounded-full text-foreground group-hover/row:visible"
                  >
                    <PlayIcon weight="fill" />
                  </Button>
                </>
              )}
            </div>

            <div className="min-w-0 flex-1 py-1.5">
              <div className={cn('flex items-center gap-1.5 truncate text-sm', isPlaying && 'text-primary')}>
                <span className="truncate">{track.title}</span>
                {track.favorite && <HeartIcon weight="fill" aria-label={t('queue.favorites')} className="size-3.5 shrink-0 text-rose-500" />}
                {isDefault && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <StarIcon weight="fill" className="size-3.5 shrink-0 text-warning" />
                    </TooltipTrigger>
                    <TooltipContent>{t('tabs.setDefault')}</TooltipContent>
                  </Tooltip>
                )}
              </div>
              {showTags && track.tags.length > 0 && <div className="truncate text-xs text-muted-foreground">{track.tags.join(' · ')}</div>}
            </div>

            <div className="flex shrink-0 items-center gap-1" onDoubleClick={(e) => e.stopPropagation()}>
              <IconButton
                icon={HeadphonesIcon}
                size="icon-sm"
                label={previewing ? t('common.stopPreview') : t('common.preview')}
                active={previewing}
                className={cn(!previewing && 'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100')}
                onClick={() => void togglePreview(track.id)}
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('common.more')}
                    className="rounded-full opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
                  >
                    <DotsThreeIcon weight="bold" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownActions items={items} />
                </DropdownMenuContent>
              </DropdownMenu>
              {isAmbience ? (
                <Switch checked={isPlaying} onCheckedChange={play} aria-label={isPlaying ? t('common.stop') : t('common.play')} className="ml-1" />
              ) : (
                <span className="w-11 text-right text-xs text-muted-foreground tabular-nums">{formatDuration(track.durationMs)}</span>
              )}
            </div>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-64">
          <ContextActions items={items} />
        </ContextMenuContent>
      </ContextMenu>
    </div>
  )
}
