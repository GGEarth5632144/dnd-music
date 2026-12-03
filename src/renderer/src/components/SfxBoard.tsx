import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import {
  FolderSimpleIcon,
  HeartBreakIcon,
  HeartIcon,
  InfinityIcon,
  LightningIcon,
  PencilSimpleIcon,
  PlayIcon,
  RepeatIcon,
  StopIcon,
  TrashIcon
} from '@phosphor-icons/react'
import type { SfxPad } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renderer/components/ui/context-menu'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@renderer/components/ui/empty'
import { Kbd } from '@renderer/components/ui/kbd'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { attempt, succeeded, useStore } from '../lib/store'
import { ContextActions, IconButton } from './common'
import { AddToGroup, FavoriteMark, FavoritesEmpty, GroupBar, useBoardGroup } from './GroupBar'

/** Grid of pads: a fixed number of columns from Settings > Layout, or as many as fit ("auto"). */
export function padGrid(cols: number | 'auto'): { gridTemplateColumns: string } {
  return { gridTemplateColumns: cols === 'auto' ? 'repeat(auto-fill, minmax(8.5rem, 1fr))' : `repeat(${cols}, minmax(0, 1fr))` }
}

/** How a pad repeats, in its corner: "3" with a repeat sign, or the infinity sign for "until stopped". */
function RepeatMark({ repeat, className }: { repeat: number; className?: string }) {
  if (repeat === 1) return null
  return (
    <span className={cn('flex items-center gap-0.5 text-[0.625rem] font-semibold tabular-nums', className)}>
      {repeat === 0 ? <InfinityIcon weight="bold" className="size-3.5" /> : <RepeatIcon weight="bold" className="size-3" />}
      {repeat > 1 && repeat}
    </span>
  )
}

function toggleFavoritePad(pad: SfxPad): void {
  const favorite = !pad.favorite
  void succeeded(call('sfx.updatePad', { id: pad.id, favorite })).then(
    (ok) =>
      ok &&
      useStore
        .getState()
        .pushToast({ level: 'info', code: favorite ? 'ui.queue.favorited' : 'ui.queue.unfavorited', params: { title: text(pad.label) } })
  )
}

function Pad({ pad }: { pad: SfxPad }) {
  const { t } = useTranslation()
  const sounding = useStore((s) => s.app!.playback.sfx.includes(pad.id))
  const repeating = useStore((s) => s.app!.playback.sfxRepeating.includes(pad.id))
  const openDialog = useStore((s) => s.openDialog)
  const active = sounding || repeating
  const label = text(pad.label)
  const edit = (): void => openDialog({ type: 'pad', padId: pad.id })

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="group/pad relative">
          <Button
            variant="secondary"
            aria-pressed={active}
            data-testid={`pad-${pad.id.replace(/[^\w-]/g, '-')}`}
            onClick={() => void attempt(call('playback.triggerSfx', { padId: pad.id }))}
            className={cn(
              'relative h-[var(--pad-h)] w-full flex-col items-start justify-start rounded-2xl px-3 py-2.5 text-left whitespace-normal active:scale-[0.97]',
              active && 'bg-primary text-primary-foreground hover:bg-primary/90',
              // Waiting between two plays of a repeat: still lit, breathing, so the DM knows it will come back.
              repeating && !sounding && 'animate-pulse'
            )}
          >
            <span className="line-clamp-2 pr-5 text-[0.8125rem] leading-tight font-medium">{label}</span>
            {/* The edit pencil takes this corner on hover. */}
            {pad.favorite && <FavoriteMark lit={active} className="transition-opacity group-hover/pad:opacity-0" />}
            {/* In the corners, so a two-line name is never cut off. */}
            <RepeatMark
              repeat={pad.repeat}
              className={cn('absolute bottom-2 left-3', active ? 'text-primary-foreground/85' : 'text-muted-foreground')}
            />
            {pad.slot !== null && (
              <Kbd
                className={cn(
                  'absolute right-2 bottom-2 h-4.5 min-w-4.5 text-[0.625rem]',
                  active && 'bg-primary-foreground/20 text-primary-foreground'
                )}
              >
                {pad.slot}
              </Kbd>
            )}
          </Button>
          <IconButton
            icon={PencilSimpleIcon}
            size="icon-xs"
            label={t('sfx.edit')}
            data-testid={`pad-edit-${pad.id.replace(/[^\w-]/g, '-')}`}
            className="absolute top-1.5 right-1.5 opacity-0 group-hover/pad:opacity-100 focus-visible:opacity-100"
            onClick={edit}
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <ContextActions
          items={[
            active
              ? { label: t('common.stop'), icon: StopIcon, onSelect: () => void attempt(call('playback.stopSfx', { padId: pad.id })) }
              : { label: t('common.play'), icon: PlayIcon, onSelect: () => void attempt(call('playback.triggerSfx', { padId: pad.id })) },
            { label: t('sfx.edit'), icon: PencilSimpleIcon, onSelect: edit },
            {
              label: pad.favorite ? t('queue.unfavorite') : t('queue.favorite'),
              icon: pad.favorite ? HeartBreakIcon : HeartIcon,
              onSelect: () => toggleFavoritePad(pad)
            },
            { label: t('groups.manage'), icon: FolderSimpleIcon, onSelect: () => openDialog({ type: 'groups', kind: 'sfx', itemId: pad.id }) },
            {
              label: t('common.delete'),
              icon: TrashIcon,
              destructive: true,
              separator: true,
              onSelect: () =>
                openDialog({
                  type: 'confirm',
                  danger: true,
                  confirmLabel: t('common.delete'),
                  message: t('sfx.deleteConfirm', { label }),
                  onConfirm: () => void attempt(call('sfx.deletePad', { id: pad.id }))
                })
            }
          ]}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * Grid of sound pads, narrowed by the DM's own groups. Press a pad to play it, press a lit pad to stop it.
 * `columns` comes from Settings > Layout; "auto" fills the width (used when the panel sits under the track list).
 */
export function SfxBoard({ columns }: { columns?: number | 'auto' }) {
  const { t } = useTranslation()
  // Select the stable array from the store and filter outside the selector (a new array per call would re-render forever).
  const allPads = useStore((s) => s.library!.sfxPads)
  const configured = useStore((s) => s.settings!.layout.sfxColumns)
  const { current, favorites } = useBoardGroup('sfx')

  const pads = allPads.filter((p) => !p.hidden)
  const shown = current
    ? current.itemIds.map((id) => pads.find((p) => p.id === id)).filter((p): p is SfxPad => !!p)
    : favorites
      ? pads.filter((p) => p.favorite)
      : pads

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="sfx-board">
      <GroupBar kind="sfx" />
      <ScrollArea className="min-h-0 flex-1">
        {shown.length === 0 && current ? (
          <AddToGroup kind="sfx" groupId={current.id} empty />
        ) : shown.length === 0 && favorites ? (
          <FavoritesEmpty />
        ) : shown.length === 0 ? (
          <Empty className="py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <LightningIcon />
              </EmptyMedia>
              <EmptyDescription>{t('sfx.empty')}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid gap-[var(--gap)] px-4 pt-0.5 pb-4" style={padGrid(columns ?? configured)}>
            {shown.map((pad) => (
              <Pad key={pad.id} pad={pad} />
            ))}
            {current && <AddToGroup kind="sfx" groupId={current.id} />}
          </div>
        )}
      </ScrollArea>
    </div>
  )
}
