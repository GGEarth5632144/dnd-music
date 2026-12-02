import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { ArrowRightLeft, Ellipsis, EyeOff, GripVertical, Headphones, Pencil, Play, Power, Star, StarOff, Trash, X } from 'lucide-react'
import type { Tab, Track } from '@shared/types'
import { call } from '../lib/api'
import { cx, formatDuration } from '../lib/format'
import { togglePreview } from '../lib/preview'
import { TRACK_DRAG_TYPE, attempt, useStore, type TrackDragPayload } from '../lib/store'
import { IconButton, Menu, type MenuItem } from './ui'

export function confirmDeleteTrack(track: Track, t: TFunction): void {
  const { openDialog } = useStore.getState()
  openDialog({
    type: 'confirm',
    danger: true,
    message: track.source === 'builtin' ? t('tracks.hideConfirm', { title: track.title }) : t('tracks.deleteConfirm', { title: track.title }),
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

export function TrackRow({ track, tab }: { track: Track; tab: Tab | null }) {
  const { t } = useTranslation()
  const playback = useStore((s) => s.app!.playback)
  const previewing = useStore((s) => s.previewTrackId === track.id)
  const openDialog = useStore((s) => s.openDialog)

  const isAmbience = track.kind === 'ambience'
  const isPlaying = isAmbience ? playback.ambience.includes(track.id) : playback.music?.trackId === track.id
  const isDefault = !!tab && tab.ambienceIds.includes(track.id)
  const progress = !isAmbience && isPlaying && playback.music ? playback.music.positionMs / Math.max(1, playback.music.durationMs) : 0

  const play = (): void => {
    if (isAmbience) void attempt(call('playback.toggleAmbience', { trackId: track.id }))
    else void attempt(call('playback.playTrack', { trackId: track.id, tabId: tab?.id ?? null }))
  }

  const items: MenuItem[] = [{ label: t('common.edit'), icon: Pencil, onSelect: () => openDialog({ type: 'track', trackId: track.id }) }]
  items.push({
    label: t('move.menu'),
    icon: ArrowRightLeft,
    onSelect: () => openDialog({ type: 'move', trackIds: [track.id], fromTabId: tab?.id ?? null })
  })
  if (tab && isAmbience) {
    items.push({
      label: isDefault ? t('tabs.unsetDefault') : t('tabs.setDefault'),
      icon: isDefault ? StarOff : Star,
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
  if (tab) items.push({ label: t('tabs.removeFromTab'), icon: X, onSelect: () => removeFromTabWithUndo(tab, track, t('common.undo')) })
  items.push({
    label: track.source === 'builtin' ? t('common.hide') : t('common.delete'),
    icon: track.source === 'builtin' ? EyeOff : Trash,
    danger: true,
    onSelect: () => confirmDeleteTrack(track, t)
  })

  return (
    <div
      draggable
      title={t('move.dragHint')}
      onDragStart={(e) => {
        const payload: TrackDragPayload = { trackIds: [track.id], fromTabId: tab?.id ?? null }
        e.dataTransfer.setData(TRACK_DRAG_TYPE, JSON.stringify(payload))
        e.dataTransfer.effectAllowed = 'copyMove'
      }}
      className={cx(
        'group relative flex cursor-grab items-center gap-3 overflow-hidden rounded-lg px-2 py-1.5 transition-colors active:cursor-grabbing',
        isPlaying ? 'bg-gold/10' : 'hover:bg-panel-2'
      )}
    >
      <GripVertical className="relative -mr-2 size-3.5 shrink-0 text-muted/40 group-hover:text-muted" />
      {progress > 0 && <div className="absolute inset-y-0 left-0 bg-gold/10" style={{ width: `${progress * 100}%` }} />}
      <IconButton
        icon={isAmbience ? Power : Play}
        label={isAmbience ? (isPlaying ? t('common.stop') : t('common.play')) : t('common.play')}
        active={isPlaying}
        onClick={play}
        className="relative"
      />
      <div className="relative min-w-0 flex-1">
        <div className={cx('truncate text-sm', isPlaying && 'font-semibold text-gold')}>
          {isDefault && <Star className="mr-1 inline size-3 -translate-y-px fill-gold text-gold" />}
          {track.title}
          {isAmbience && (
            <span className="ml-2 rounded bg-panel-2 px-1.5 py-0.5 align-middle text-[10px] font-normal text-muted">
              {t('tracks.kinds.ambience')}
            </span>
          )}
        </div>
        {track.tags.length > 0 && <div className="truncate text-xs text-muted">{track.tags.join(' · ')}</div>}
      </div>
      <span className="relative text-xs text-muted tabular-nums">{isAmbience ? 'loop' : formatDuration(track.durationMs)}</span>
      <IconButton
        icon={Headphones}
        label={previewing ? t('common.stopPreview') : t('common.preview')}
        active={previewing}
        size="sm"
        className="relative"
        onClick={() => void togglePreview(track.id)}
      />
      <div className="relative">
        <Menu trigger={<IconButton icon={Ellipsis} label={t('common.more')} size="sm" />} items={items} />
      </div>
    </div>
  )
}
