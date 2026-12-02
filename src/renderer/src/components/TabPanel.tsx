import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  GearSixIcon,
  ListNumbersIcon,
  MagnifyingGlassIcon,
  MusicNotesIcon,
  PlayIcon,
  RepeatOnceIcon,
  ShuffleIcon,
  UploadSimpleIcon,
  XIcon,
  type Icon
} from '@phosphor-icons/react'
import { PLAYBACK_MODES, type PlaybackMode, type Track } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renderer/components/ui/empty'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@renderer/components/ui/input-group'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renderer/components/ui/select'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { tabIcon } from '../lib/icons'
import { attempt, useStore } from '../lib/store'
import { IconButton } from './common'
import { TrackRow } from './TrackRow'

export const MODE_ICONS: Record<PlaybackMode, Icon> = {
  shuffle: ShuffleIcon,
  sequential: ListNumbersIcon,
  loop_one: RepeatOnceIcon
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h2 className="flex items-baseline gap-2 px-2 pt-2 pb-1 text-[0.8125rem] font-semibold">
        {title}
        <span className="text-xs font-normal text-muted-foreground">{count}</span>
      </h2>
      <div>{children}</div>
    </section>
  )
}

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
  const ambience = tracks.filter((x) => x.kind === 'ambience')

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

  if (!tab) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MusicNotesIcon />
          </EmptyMedia>
          <EmptyTitle>{t('tabs.new')}</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => openDialog({ type: 'tab', tabId: null })}>{t('tabs.new')}</Button>
        </EmptyContent>
      </Empty>
    )
  }

  const TabIcon = tabIcon(tab.icon)
  const importHere = (): void => openDialog({ type: 'import', paths: [], kind: 'music', tabId: tab.id })

  return (
    <section className="flex h-full min-w-0 flex-col">
      <header className="space-y-4 px-5 pt-5 pb-3">
        <div className="flex items-center gap-4">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary">
            <TabIcon className="size-6" weight="fill" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl leading-tight font-semibold tracking-tight">{text(tab.name, lang)}</h1>
            <p className="text-[0.8125rem] text-muted-foreground">
              {t('tracks.count', { count: tracks.length })} · {t(`tabs.modes.${tab.mode}`)}
            </p>
          </div>
          <Button
            size="lg"
            disabled={music.length === 0 && tab.ambienceIds.length === 0}
            onClick={() => void attempt(call('playback.playTab', { tabId: tab.id }))}
          >
            <PlayIcon weight="fill" data-icon="inline-start" />
            {t('tabs.playTab')}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <InputGroup className="h-9 flex-1 rounded-full">
            <InputGroupAddon>
              <MagnifyingGlassIcon />
            </InputGroupAddon>
            <InputGroupInput placeholder={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
            {search && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton size="icon-xs" className="rounded-full" aria-label={t('common.close')} onClick={() => setSearch('')}>
                  <XIcon />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <Select value={tab.mode} onValueChange={(mode) => void attempt(call('tabs.update', { id: tab.id, mode: mode as PlaybackMode }))}>
            <SelectTrigger className="w-40" aria-label={t('tabs.mode')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {PLAYBACK_MODES.map((mode) => {
                const ModeIcon = MODE_ICONS[mode]
                return (
                  <SelectItem key={mode} value={mode}>
                    <ModeIcon />
                    {t(`tabs.modes.${mode}`)}
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
          <IconButton icon={UploadSimpleIcon} variant="secondary" label={t('common.import')} onClick={importHere} />
          <IconButton icon={GearSixIcon} variant="secondary" label={t('tabs.edit')} onClick={() => openDialog({ type: 'tab', tabId: tab.id })} />
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-3 px-3 pb-4">
          {query ? (
            <Section title={t('tabs.searchResults')} count={results.length}>
              {results.length === 0 ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">{t('tabs.noResults')}</p>
              ) : (
                results.map((track) => <TrackRow key={track.id} track={track} tab={null} />)
              )}
            </Section>
          ) : tracks.length === 0 ? (
            <Empty className="py-16">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MusicNotesIcon />
                </EmptyMedia>
                <EmptyTitle>{t('tabs.emptyMusic')}</EmptyTitle>
                <EmptyDescription>{t('tabs.emptyHint')}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button onClick={importHere}>
                  <UploadSimpleIcon data-icon="inline-start" />
                  {t('common.import')}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <>
              {music.length > 0 && (
                <Section title={t('tabs.music')} count={music.length}>
                  {music.map((track, i) => (
                    <TrackRow key={track.id} track={track} tab={tab} index={i + 1} />
                  ))}
                </Section>
              )}
              {ambience.length > 0 && (
                <Section title={t('tabs.ambience')} count={ambience.length}>
                  {ambience.map((track) => (
                    <TrackRow key={track.id} track={track} tab={tab} />
                  ))}
                </Section>
              )}
            </>
          )}
        </div>
      </ScrollArea>
    </section>
  )
}
