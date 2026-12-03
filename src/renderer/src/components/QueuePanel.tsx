import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type Modifier } from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowsClockwiseIcon, DotsSixVerticalIcon, QueueIcon, StopCircleIcon, XIcon } from '@phosphor-icons/react'
import type { Track } from '@shared/types'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@renderer/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { call } from '../lib/api'
import { formatDuration, text } from '../lib/format'
import { attempt, useStore } from '../lib/store'
import { Equalizer, IconButton } from './common'

function Heading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex h-8 items-center justify-between gap-2 px-4 pt-2">
      <h4 className="truncate text-xs font-medium text-muted-foreground">{children}</h4>
      {action}
    </div>
  )
}

/** One song in the queue: its name and tags, its length, and (on hover) the button that takes it out. */
function SongRow({
  track,
  playing = false,
  onRemove,
  removeLabel,
  handle,
  className,
  ...rest
}: {
  track: Track | undefined
  playing?: boolean
  onRemove?: () => void
  removeLabel?: string
  handle?: React.ComponentProps<'span'>
} & React.ComponentProps<'div'>) {
  return (
    <div className={cn('group/row flex h-11 items-center gap-2 rounded-xl px-2 hover:bg-secondary/60', className)} {...rest}>
      {handle ? (
        <span {...handle} className="flex h-8 w-5 shrink-0 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing">
          <DotsSixVerticalIcon className="size-4" weight="bold" />
        </span>
      ) : (
        <span className="flex w-5 shrink-0 justify-center">{playing && <Equalizer />}</span>
      )}
      <div className="min-w-0 flex-1">
        <div className={cn('truncate text-sm', playing && 'font-medium text-primary')}>{track?.title ?? '?'}</div>
        {track && track.tags.length > 0 && <div className="truncate text-[0.6875rem] text-muted-foreground">{track.tags.join(' · ')}</div>}
      </div>
      {track && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatDuration(track.durationMs)}</span>}
      {onRemove && (
        <IconButton
          icon={XIcon}
          size="icon-xs"
          label={removeLabel ?? ''}
          className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
          onClick={onRemove}
        />
      )}
    </div>
  )
}

/** A song that can be dragged by its handle to another place in its list. */
function SortableSong({ id, track, removeLabel, onRemove }: { id: string; track: Track | undefined; removeLabel: string; onRemove: () => void }) {
  const { t } = useTranslation()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <SongRow
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(isDragging && 'relative z-10 bg-secondary shadow-lg')}
      track={track}
      handle={{ ...attributes, ...listeners, 'aria-label': t('scenes.dragToReorder') }}
      removeLabel={removeLabel}
      onRemove={onRemove}
    />
  )
}

/** Rows only move up and down. */
const vertical: Modifier = ({ transform }) => ({ ...transform, x: 0 })

/**
 * Stable keys for a list that may hold the same song twice: the song and which copy of it this is. Moving a row
 * keeps its key, so React moves it instead of building it again.
 */
function keyed(ids: string[]): string[] {
  const seen = new Map<string, number>()
  return ids.map((id) => {
    const n = seen.get(id) ?? 0
    seen.set(id, n + 1)
    return `${id}#${n}`
  })
}

/**
 * One part of the queue whose songs can be reordered and taken out. The dropped order shows at once, until the
 * new state comes back from the player; without that the row would spring back for a moment first.
 */
function SortableSongs({
  ids,
  byId,
  removeLabel,
  move,
  remove,
  testId
}: {
  ids: string[]
  byId: Map<string, Track>
  removeLabel: string
  move: (from: number, to: number) => Promise<void>
  remove: (index: number) => Promise<void>
  testId: string
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const [dropped, setDropped] = useState<{ before: string; order: string[] } | null>(null)
  // A new list from the player replaces the dropped order.
  const shown = dropped && dropped.before === ids.join('\n') ? dropped.order : ids
  const keys = keyed(shown)

  const onDragEnd = ({ active, over }: DragEndEvent): void => {
    if (!over || active.id === over.id) return
    const from = keys.indexOf(String(active.id))
    const to = keys.indexOf(String(over.id))
    if (from === -1 || to === -1) return
    setDropped({ before: ids.join('\n'), order: arrayMove(shown, from, to) })
    void attempt(move(from, to).then(() => true)).then((ok) => {
      if (!ok) setDropped(null)
    })
  }

  return (
    <div className="px-2" data-testid={testId}>
      <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[vertical]} onDragEnd={onDragEnd}>
        <SortableContext items={keys} strategy={verticalListSortingStrategy}>
          {shown.map((id, i) => (
            <SortableSong key={keys[i]} id={keys[i]!} track={byId.get(id)} removeLabel={removeLabel} onRemove={() => void attempt(remove(i))} />
          ))}
        </SortableContext>
      </DndContext>
    </div>
  )
}

/**
 * The whole queue, like Spotify's: the song playing now, the songs the DM added (they always play next, in the
 * order added; clear, reorder or take one out), then the rest of the playlist or scene. Nothing is picked for the
 * DM: after the last song the music stops, unless repeat is on.
 */
export function QueuePanel() {
  const { t } = useTranslation()
  const playback = useStore((s) => s.app!.playback)
  const tracks = useStore((s) => s.library!.tracks)
  const tabs = useStore((s) => s.library!.tabs)
  const scenes = useStore((s) => s.library!.scenes)
  const byId = useMemo(() => new Map(tracks.map((x) => [x.id, x])), [tracks])
  const { music, queued, upcoming, contextLoops, activeTabId, activeSceneId } = playback

  const scene = activeSceneId ? scenes.find((s) => s.id === activeSceneId) : undefined
  const tab = activeTabId ? tabs.find((x) => x.id === activeTabId) : undefined
  const contextName = scene ? text(scene.name) : tab ? text(tab.name) : null
  const nothing = !music && queued.length === 0 && upcoming.length === 0

  return (
    <div className="flex max-h-[min(70vh,40rem)] flex-col" data-testid="queue-panel">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <QueueIcon className="size-4 text-primary" weight="fill" />
        <h3 className="text-sm font-semibold">{t('queue.title')}</h3>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        {nothing ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">{t('queue.empty')}</p>
        ) : (
          <>
            {music && (
              <>
                <Heading>{t('queue.nowPlaying')}</Heading>
                <div className="px-2">
                  <SongRow track={byId.get(music.trackId)} playing />
                </div>
              </>
            )}

            {queued.length > 0 && (
              <>
                <Heading
                  action={
                    <Button
                      variant="ghost"
                      size="xs"
                      className="h-6 rounded-full px-2 text-xs text-muted-foreground"
                      data-testid="queue-clear"
                      onClick={() => void attempt(call('playback.clearQueue'))}
                    >
                      {t('queue.clear')}
                    </Button>
                  }
                >
                  {t('queue.nextInQueue')}
                </Heading>
                <SortableSongs
                  ids={queued}
                  byId={byId}
                  removeLabel={t('queue.remove')}
                  move={(from, to) => call('playback.moveInQueue', { from, to })}
                  remove={(index) => call('playback.removeFromQueue', { index })}
                  testId="queue-queued"
                />
              </>
            )}

            {upcoming.length > 0 && (
              <>
                <Heading>{contextName ? t('queue.nextFrom', { name: contextName }) : t('queue.nextFromPlaylist')}</Heading>
                <SortableSongs
                  ids={upcoming}
                  byId={byId}
                  removeLabel={t('queue.skip')}
                  move={(from, to) => call('playback.moveUpcoming', { from, to })}
                  remove={(index) => call('playback.removeUpcoming', { index })}
                  testId="queue-upcoming"
                />
              </>
            )}

            <p className="flex items-center gap-2 px-4 pt-3 text-xs text-muted-foreground">
              {contextLoops ? <ArrowsClockwiseIcon className="size-3.5 shrink-0" /> : <StopCircleIcon className="size-3.5 shrink-0" />}
              {contextLoops ? t('queue.startsOver') : t('queue.endsHere')}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

/** The queue button in the player bar; the number is how many songs the DM added. */
export function QueueButton() {
  const { t } = useTranslation()
  const queuedCount = useStore((s) => s.app!.playback.queued.length)
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className={cn('relative rounded-full', open && 'bg-secondary text-primary')}
              aria-label={t('queue.title')}
              data-testid="queue-button"
            >
              <QueueIcon weight={open ? 'fill' : undefined} />
              {queuedCount > 0 && (
                <Badge className="absolute -top-1 -right-1 h-4 min-w-4 rounded-full px-1 text-[0.625rem] tabular-nums">{queuedCount}</Badge>
              )}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{t('queue.title')}</TooltipContent>
      </Tooltip>
      <PopoverContent
        ref={panelRef}
        align="end"
        side="top"
        className="w-[26rem] gap-0 p-0"
        // Radix focuses the first button when the panel opens, and a focused button opens its tooltip: "Skip this
        // song" floated over a row the pointer never touched. Focus the panel itself instead; Tab still walks in.
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          panelRef.current?.focus()
        }}
      >
        <QueuePanel />
      </PopoverContent>
    </Popover>
  )
}
