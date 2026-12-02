import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import {
  ArrowsLeftRightIcon,
  DotsThreeIcon,
  EyeSlashIcon,
  HeadphonesIcon,
  PencilSimpleIcon,
  PlayIcon,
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
import { TRACK_DRAG_TYPE, attempt, useStore, type TrackDragPayload } from '../lib/store'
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
    useStore.getState().pushToast(
      { level: 'info', code: 'ui.tabs.removedFromTab', params: { title: track.title } },
      { label: undoLabel, run: () => void attempt(call('tabs.addTracks', { tabId: tab.id, trackIds: [track.id] })) }
    )
  })
}

function trackActions(track: Track, tab: Tab | null, t: TFunction): MenuAction[] {
  const { openDialog } = useStore.getState()
  const isDefault = !!tab && tab.ambienceIds.includes(track.id)
  const items: MenuAction[] = [
    { label: t('common.edit'), icon: PencilSimpleIcon, onSelect: () => openDialog({ type: 'track', trackId: track.id }) },
    {
      label: t('move.menu'),
      icon: ArrowsLeftRightIcon,
      onSelect: () => openDialog({ type: 'move', trackIds: [track.id], fromTabId: tab?.id ?? null })
    }
  ]
  if (tab && track.kind === 'ambience') {
    items.push({
      label: isDefault ? t('tabs.unsetDefault') : t('tabs.setDefault'),
      icon: StarIcon,
      disabled: !isDefault && tab.ambienceIds.length >= 3,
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

/**
 * One music or ambience row, laid out like Apple Music: number (play on hover, bars while playing), title and tags,
 * then duration and actions. Ambience rows end in a switch because they are loops you turn on and off.
 * Double-click plays, right-click opens the same menu as the "..." button, and rows can be dragged onto a tab chip.
 */
export function TrackRow({ track, tab, index }: { track: Track; tab: Tab | null; index?: number }) {
  const { t } = useTranslation()
  const playback = useStore((s) => s.app!.playback)
  const previewing = useStore((s) => s.previewTrackId === track.id)
  const showTags = useStore((s) => s.settings!.layout.showTags)

  const isAmbience = track.kind === 'ambience'
  const isPlaying = isAmbience ? playback.ambience.includes(track.id) : playback.music?.trackId === track.id
  const isDefault = !!tab && tab.ambienceIds.includes(track.id)
  const items = trackActions(track, tab, t)

  const play = (): void => {
    if (isAmbience) void attempt(call('playback.toggleAmbience', { trackId: track.id }))
    else void attempt(call('playback.playTrack', { trackId: track.id, tabId: tab?.id ?? null }))
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          draggable
          onDragStart={(e) => {
            const payload: TrackDragPayload = { trackIds: [track.id], fromTabId: tab?.id ?? null }
            e.dataTransfer.setData(TRACK_DRAG_TYPE, JSON.stringify(payload))
            e.dataTransfer.effectAllowed = 'copyMove'
          }}
          onDoubleClick={play}
          className={cn(
            'group/row flex min-h-[var(--row-h)] items-center gap-3 rounded-xl px-2 transition-colors hover:bg-foreground/5 data-[state=open]:bg-foreground/5',
            isPlaying && 'bg-primary/10 hover:bg-primary/15'
          )}
        >
          <div className="relative flex size-8 shrink-0 items-center justify-center">
            {isAmbience ? (
              isPlaying ? <Equalizer paused={playback.paused} /> : <WavesIcon className="size-4 text-muted-foreground" />
            ) : (
              <>
                <span className="text-[0.8125rem] text-muted-foreground tabular-nums group-hover/row:invisible">
                  {isPlaying ? <Equalizer paused={playback.paused} /> : (index ?? '')}
                </span>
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
            <div className={cn('flex items-center gap-1.5 truncate text-sm', isPlaying && 'font-medium text-primary')}>
              <span className="truncate">{track.title}</span>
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
  )
}
