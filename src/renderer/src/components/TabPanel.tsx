import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ListMusic, Play, Search, Settings2, Upload } from 'lucide-react'
import { PLAYBACK_MODES, type PlaybackMode, type Track } from '@shared/types'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { tabIcon } from '../lib/icons'
import { attempt, useStore } from '../lib/store'
import { TrackRow } from './TrackRow'
import { Button, EmptyState, IconButton, Menu, inputClass } from './ui'

export function TabPanel() {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const lang = useStore((s) => s.app!.language)
  const selectedTabId = useStore((s) => s.selectedTabId)
  const search = useStore((s) => s.search)
  const setSearch = useStore((s) => s.setSearch)
  const openDialog = useStore((s) => s.openDialog)

  const tab = library.tabs.find((x) => x.id === selectedTabId) ?? null
  const byId = useMemo(() => new Map(library.tracks.map((track) => [track.id, track])), [library.tracks])
  const tracks = useMemo(
    () => (tab ? tab.trackIds.map((id) => byId.get(id)).filter((x): x is Track => !!x && !x.hidden) : []),
    [tab, byId]
  )
  const music = tracks.filter((x) => x.kind === 'music')
  // Music and ambience share one list: music first, then the loops that play on top of it.
  const ordered = [...music, ...tracks.filter((x) => x.kind === 'ambience')]

  const query = search.trim().toLowerCase()
  const results = useMemo(
    () =>
      query
        ? library.tracks.filter(
            (x) =>
              !x.hidden &&
              x.kind !== 'sfx' &&
              (x.title.toLowerCase().includes(query) || x.tags.some((tag) => tag.toLowerCase().includes(query)))
          )
        : [],
    [query, library.tracks]
  )

  if (!tab) return <EmptyState icon={ListMusic} title={t('tabs.new')} />
  const Icon = tabIcon(tab.icon)

  return (
    <section className="flex h-full min-w-0 flex-col">
      <div className="flex items-center gap-3 border-b border-line px-5 py-3">
        <div className="flex size-10 items-center justify-center rounded-xl" style={{ background: `${tab.color}26`, color: tab.color }}>
          <Icon className="size-5" />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold">{text(tab.name, lang)}</h1>
          <p className="text-xs text-muted">{t('tracks.count', { count: tracks.length })}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="primary"
            icon={Play}
            disabled={music.length === 0 && tab.ambienceIds.length === 0}
            onClick={() => void attempt(call('playback.playTab', { tabId: tab.id }))}
          >
            {t('tabs.playTab')}
          </Button>
          <Menu
            trigger={<Button variant="secondary">{t(`tabs.modes.${tab.mode}`)}</Button>}
            items={PLAYBACK_MODES.map((mode: PlaybackMode) => ({
              label: t(`tabs.modes.${mode}`),
              onSelect: () => void attempt(call('tabs.update', { id: tab.id, mode }))
            }))}
          />
          <IconButton icon={Upload} label={t('common.import')} onClick={() => openDialog({ type: 'import', paths: [], kind: 'music', tabId: tab.id })} />
          <IconButton icon={Settings2} label={t('tabs.edit')} onClick={() => openDialog({ type: 'tab', tabId: tab.id })} />
        </div>
      </div>

      <div className="px-5 pt-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted" />
          <input className={`${inputClass} pl-9`} placeholder={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {query ? (
          <>
            <h2 className="px-2 pb-2 text-xs font-semibold tracking-wide text-muted uppercase">{t('tabs.searchResults')}</h2>
            {results.length === 0 ? (
              <p className="px-2 text-sm text-muted">{t('tabs.noResults')}</p>
            ) : (
              results.map((track) => <TrackRow key={track.id} track={track} tab={null} />)
            )}
          </>
        ) : ordered.length === 0 ? (
          <EmptyState
            icon={ListMusic}
            title={t('tabs.emptyMusic')}
            hint={t('tabs.emptyHint')}
            action={
              <Button icon={Upload} onClick={() => openDialog({ type: 'import', paths: [], kind: 'music', tabId: tab.id })}>
                {t('common.import')}
              </Button>
            }
          />
        ) : (
          ordered.map((track) => <TrackRow key={track.id} track={track} tab={tab} />)
        )}
      </div>
    </section>
  )
}
