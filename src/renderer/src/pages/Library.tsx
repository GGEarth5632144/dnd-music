import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, Headphones, Library, Pencil, Search, Trash, Upload } from 'lucide-react'
import { TRACK_KINDS, type TrackKind } from '@shared/types'
import { call } from '../lib/api'
import { cx, formatDuration, text } from '../lib/format'
import { togglePreview } from '../lib/preview'
import { attempt, useStore } from '../lib/store'
import { confirmDeleteTrack } from '../components/TrackRow'
import { Button, EmptyState, IconButton, Toggle, inputClass } from '../components/ui'

export function LibraryPage() {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const lang = useStore((s) => s.app!.language)
  const previewTrackId = useStore((s) => s.previewTrackId)
  const openDialog = useStore((s) => s.openDialog)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<TrackKind | 'all'>('all')
  const [showHidden, setShowHidden] = useState(false)

  const tabsByTrack = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const tab of library.tabs) {
      for (const id of tab.trackIds) map.set(id, [...(map.get(id) ?? []), text(tab.name, lang)])
    }
    return map
  }, [library.tabs, lang])

  const q = query.trim().toLowerCase()
  const rows = library.tracks.filter(
    (track) =>
      (showHidden || !track.hidden) &&
      (kind === 'all' || track.kind === kind) &&
      (!q || track.title.toLowerCase().includes(q) || track.tags.some((tag) => tag.toLowerCase().includes(q)))
  )

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-panel px-5 py-3">
        <div className="relative w-72">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted" />
          <input className={`${inputClass} pl-9`} placeholder={t('common.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="flex gap-1">
          {(['all', ...TRACK_KINDS] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={cx(
                'rounded-full px-3 py-1.5 text-xs',
                kind === k ? 'bg-gold text-ink' : 'bg-panel-2 text-muted hover:text-text'
              )}
            >
              {k === 'all' ? t('tracks.all') : t(`tracks.kinds.${k}`)}
            </button>
          ))}
        </div>
        <div className="w-56">
          <Toggle checked={showHidden} onChange={setShowHidden} label={t('tracks.showHidden')} />
        </div>
        <span className="text-xs text-muted">{t('tracks.count', { count: rows.length })}</span>
        <Button
          variant="primary"
          icon={Upload}
          className="ml-auto"
          onClick={() => openDialog({ type: 'import', paths: [], kind: kind === 'all' ? 'music' : kind, tabId: null })}
        >
          {t('common.import')}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <EmptyState icon={Library} title={t('tracks.empty')} hint={t('tabs.emptyHint')} />
        ) : (
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-bg text-left text-xs text-muted">
              <tr>
                <th className="px-5 py-2 font-medium">{t('tracks.title')}</th>
                <th className="px-3 py-2 font-medium">{t('tracks.kind')}</th>
                <th className="px-3 py-2 font-medium">{t('tracks.duration')}</th>
                <th className="px-3 py-2 font-medium">{t('tracks.tabs')}</th>
                <th className="px-3 py-2 font-medium">{t('tracks.source')}</th>
                <th className="px-5 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((track) => (
                <tr key={track.id} className={cx('border-t border-line/60 hover:bg-panel', track.hidden && 'opacity-50')}>
                  <td className="max-w-80 truncate px-5 py-2" title={track.title}>
                    {track.title}
                  </td>
                  <td className="px-3 py-2 text-muted">{t(`tracks.kinds.${track.kind}`)}</td>
                  <td className="px-3 py-2 text-muted tabular-nums">{formatDuration(track.durationMs)}</td>
                  <td className="max-w-64 truncate px-3 py-2 text-xs text-muted">{(tabsByTrack.get(track.id) ?? []).join(', ')}</td>
                  <td className="px-3 py-2 text-xs text-muted">{t(`tracks.sources.${track.source}`)}</td>
                  <td className="px-5 py-1">
                    <div className="flex justify-end gap-1">
                      <IconButton
                        icon={Headphones}
                        size="sm"
                        label={t('common.preview')}
                        active={previewTrackId === track.id}
                        onClick={() => void togglePreview(track.id)}
                      />
                      <IconButton icon={Pencil} size="sm" label={t('common.edit')} onClick={() => openDialog({ type: 'track', trackId: track.id })} />
                      <IconButton
                        icon={track.hidden ? Eye : EyeOff}
                        size="sm"
                        label={track.hidden ? t('common.unhide') : t('common.hide')}
                        onClick={() => void attempt(call('library.setTrackHidden', { id: track.id, hidden: !track.hidden }))}
                      />
                      {track.source === 'user' && (
                        <IconButton
                          icon={Trash}
                          size="sm"
                          label={t('common.delete')}
                          className="hover:text-danger"
                          onClick={() => confirmDeleteTrack(track, t)}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
