import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import {
  ArrowsLeftRightIcon,
  BooksIcon,
  EyeIcon,
  EyeSlashIcon,
  HeadphonesIcon,
  HeartBreakIcon,
  HeartIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  TagIcon,
  TrashIcon,
  UploadSimpleIcon,
  XIcon
} from '@phosphor-icons/react'
import { TRACK_KINDS, type Track, type TrackKind } from '@shared/types'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renderer/components/ui/context-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renderer/components/ui/empty'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renderer/components/ui/input-group'
import { Label } from '@renderer/components/ui/label'
import { Switch } from '@renderer/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { call } from '../lib/api'
import { formatDuration, text } from '../lib/format'
import { SlidingIndicator } from '../lib/motion'
import { togglePreview } from '../lib/preview'
import { attempt, succeeded, useStore } from '../lib/store'
import { SpacerRow, useVirtualRows } from '../lib/virtual-rows'
import { ContextActions, IconButton, PageTitle, type MenuAction } from '../components/common'
import { confirmDeleteTrack, toggleFavorite } from '../components/TrackRow'

type LibraryFilter = TrackKind | 'all' | 'favorites'
const FILTERS: readonly LibraryFilter[] = ['all', 'favorites', ...TRACK_KINDS]

export function LibraryPage() {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const previewTrackId = useStore((s) => s.previewTrackId)
  const showTags = useStore((s) => s.settings!.layout.showTags)
  const openDialog = useStore((s) => s.openDialog)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<LibraryFilter>('all')
  const filterRef = useRef<HTMLDivElement>(null)
  const [showHidden, setShowHidden] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkTag, setBulkTag] = useState('')

  const tabsByTrack = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const tab of library.tabs) {
      for (const id of tab.trackIds) map.set(id, [...(map.get(id) ?? []), text(tab.name)])
    }
    return map
  }, [library.tabs])

  const q = query.trim().toLowerCase()
  const rows = library.tracks.filter(
    (track) =>
      (showHidden || !track.hidden) &&
      (kind === 'all' || (kind === 'favorites' ? track.favorite : track.kind === kind)) &&
      (!q || track.title.toLowerCase().includes(q) || track.tags.some((tag) => tag.toLowerCase().includes(q)))
  )
  const hiddenCount = library.tracks.filter((track) => track.hidden).length
  // A library of a few thousand files stays smooth: only the rows on screen are rendered.
  const virtual = useVirtualRows(rows.length, { rowRem: 3, headerRem: 2.5 })

  // Selection only counts rows that are still visible with the current filters.
  const selectedRows = rows.filter((r) => selected.has(r.id))
  const allShownSelected = rows.length > 0 && rows.every((r) => selected.has(r.id))
  const toggle = (id: string): void =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const actions = (track: Track): MenuAction[] => [
    { label: t('common.preview'), icon: HeadphonesIcon, onSelect: () => void togglePreview(track.id) },
    {
      label: track.favorite ? t('queue.unfavorite') : t('queue.favorite'),
      icon: track.favorite ? HeartBreakIcon : HeartIcon,
      onSelect: () => toggleFavorite(track)
    },
    { label: t('common.edit'), icon: PencilSimpleIcon, onSelect: () => openDialog({ type: 'track', trackId: track.id }) },
    ...(track.kind !== 'sfx'
      ? [{ label: t('move.menu'), icon: ArrowsLeftRightIcon, onSelect: () => openDialog({ type: 'move', trackIds: [track.id], fromTabId: null }) }]
      : []),
    {
      label: track.hidden ? t('common.unhide') : t('common.hide'),
      icon: track.hidden ? EyeIcon : EyeSlashIcon,
      separator: true,
      onSelect: () => void attempt(call('library.setTrackHidden', { id: track.id, hidden: !track.hidden }))
    },
    ...(track.source === 'user'
      ? [{ label: t('common.delete'), icon: TrashIcon, destructive: true, onSelect: () => confirmDeleteTrack(track, t) }]
      : [])
  ]

  return (
    <div className="flex h-full flex-col gap-4 px-6 pt-3 pb-4">
      <PageTitle
        title={t('nav.library')}
        subtitle={t('tracks.count', { count: rows.length })}
        actions={
          <Button onClick={() => openDialog({ type: 'import', paths: [], kind: kind === 'all' || kind === 'favorites' ? 'music' : kind, tabId: null })}>
            <UploadSimpleIcon data-icon="inline-start" />
            {t('common.import')}
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <InputGroup className="h-9 w-72 rounded-full">
          <InputGroupAddon>
            <MagnifyingGlassIcon />
          </InputGroupAddon>
          <InputGroupInput placeholder={t('common.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </InputGroup>
        <ToggleGroup
          ref={filterRef}
          type="single"
          spacing={0}
          value={kind}
          onValueChange={(v) => v && setKind(v as LibraryFilter)}
          className="relative rounded-full bg-muted p-[3px]"
        >
          <SlidingIndicator
            containerRef={filterRef}
            watch={[kind]}
            className="rounded-full bg-background shadow-xs dark:bg-foreground/20"
          />
          {FILTERS.map((k) => (
            <ToggleGroupItem
              key={k}
              value={k}
              className="pop relative z-10 h-7 gap-1 rounded-full! px-3.5 text-xs text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:bg-transparent data-[state=on]:text-foreground"
            >
              {k === 'favorites' && <HeartIcon weight={kind === k ? 'fill' : undefined} className="text-rose-500" />}
              {k === 'all' ? t('tracks.all') : k === 'favorites' ? t('queue.favorites') : t(`tracks.kinds.${k}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="ml-auto flex items-center gap-2">
          <Switch id="library-show-hidden" size="sm" checked={showHidden} onCheckedChange={setShowHidden} />
          <Label htmlFor="library-show-hidden" className="text-[0.8125rem] font-normal text-muted-foreground">
            {t('tracks.showHidden')}
            {hiddenCount > 0 && ` (${hiddenCount})`}
          </Label>
        </div>
      </div>

      {selectedRows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-primary/10 px-3 py-2 text-sm animate-in fade-in-0 slide-in-from-top-1">
          <span className="px-1 font-medium text-primary">{t('tracks.selected', { count: selectedRows.length })}</span>
          <Button
            data-testid="library-bulk-move"
            size="sm"
            variant="secondary"
            disabled={selectedRows.every((r) => r.kind === 'sfx')}
            onClick={() => openDialog({ type: 'move', trackIds: selectedRows.filter((r) => r.kind !== 'sfx').map((r) => r.id), fromTabId: null })}
          >
            <ArrowsLeftRightIcon data-icon="inline-start" />
            {t('tracks.bulkMove')}
          </Button>
          <InputGroup className="h-8 w-60 bg-card">
            <InputGroupAddon>
              <TagIcon />
            </InputGroupAddon>
            <InputGroupInput
              className="text-[0.8125rem]"
              placeholder={t('tracks.bulkTagPlaceholder')}
              value={bulkTag}
              onChange={(e) => setBulkTag(e.target.value)}
              onKeyDown={(e) => {
                const tag = bulkTag.trim().slice(0, 40)
                if (e.key === 'Enter' && tag) {
                  void succeeded(call('library.tagTracks', { trackIds: selectedRows.map((r) => r.id), add: [tag], remove: [] }))
                  setBulkTag('')
                }
              }}
            />
          </InputGroup>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>
            <XIcon data-icon="inline-start" />
            {t('tracks.clearSelection')}
          </Button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden rounded-3xl bg-card ring-1 ring-foreground/5">
        {rows.length === 0 ? (
          <Empty className="h-full">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BooksIcon />
              </EmptyMedia>
              <EmptyTitle>{t('tracks.empty')}</EmptyTitle>
              <EmptyDescription>{t('tabs.emptyHint')}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={() => openDialog({ type: 'import', paths: [], kind: 'music', tabId: null })}>
                <UploadSimpleIcon data-icon="inline-start" />
                {t('common.import')}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div ref={virtual.scrollRef} className="h-full overflow-y-auto">
            <Table className="table-fixed" containerClassName="overflow-visible">
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-10 w-12 pl-5">
                    <Checkbox
                      data-testid="library-select-all"
                      aria-label={t('import.selectAll')}
                      checked={allShownSelected ? true : selectedRows.length > 0 ? 'indeterminate' : false}
                      onCheckedChange={() => setSelected(allShownSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                    />
                  </TableHead>
                  <TableHead className="h-10">{t('tracks.title')}</TableHead>
                  <TableHead className="h-10 w-28">{t('tracks.kind')}</TableHead>
                  <TableHead className="h-10 w-20 text-right">{t('tracks.duration')}</TableHead>
                  <TableHead className="h-10 w-[24%]">{t('tracks.tabs')}</TableHead>
                  <TableHead className="h-10 w-28">{t('tracks.source')}</TableHead>
                  <TableHead className="h-10 w-36" />
                </TableRow>
              </TableHeader>
              <TableBody>
                <SpacerRow height={virtual.padTop} />
                {virtual.items.map((item) => {
                  const track = rows[item.index]!
                  const isSelected = selected.has(track.id)
                  const items = actions(track)
                  return (
                    <ContextMenu key={track.id}>
                      <ContextMenuTrigger asChild>
                        <TableRow
                          ref={virtual.measure}
                          data-index={item.index}
                          data-state={isSelected ? 'selected' : undefined}
                          onDoubleClick={() => openDialog({ type: 'track', trackId: track.id })}
                          // One line per track at the density's row height; the cell padding no longer adds to it.
                          className={cn('group/row h-[var(--row-h)] [&>td]:py-1', track.hidden && 'opacity-50')}
                        >
                          <TableCell className="pl-5">
                            <Checkbox aria-label={track.title} checked={isSelected} onCheckedChange={() => toggle(track.id)} />
                          </TableCell>
                          <TableCell>
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate">{track.title}</span>
                              {track.favorite && <HeartIcon weight="fill" className="size-3.5 shrink-0 text-rose-500" />}
                            </div>
                            {showTags && track.tags.length > 0 && (
                              <div className="truncate text-[0.6875rem] text-muted-foreground">{track.tags.join(' · ')}</div>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary" className="font-normal">
                              {t(`tracks.kinds.${track.kind}`)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right text-muted-foreground tabular-nums">{formatDuration(track.durationMs)}</TableCell>
                          <TableCell className="truncate text-xs text-muted-foreground">{(tabsByTrack.get(track.id) ?? []).join(', ')}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{t(`tracks.sources.${track.source}`)}</TableCell>
                          <TableCell className="pr-4">
                            <div className="flex justify-end gap-0.5">
                              <IconButton
                                icon={HeadphonesIcon}
                                size="icon-sm"
                                label={previewTrackId === track.id ? t('common.stopPreview') : t('common.preview')}
                                active={previewTrackId === track.id}
                                className={cn(previewTrackId !== track.id && 'opacity-0 group-hover/row:opacity-100')}
                                onClick={() => void togglePreview(track.id)}
                              />
                              <IconButton
                                icon={PencilSimpleIcon}
                                size="icon-sm"
                                label={t('common.edit')}
                                className="opacity-0 group-hover/row:opacity-100"
                                onClick={() => openDialog({ type: 'track', trackId: track.id })}
                              />
                              <IconButton
                                icon={track.hidden ? EyeIcon : EyeSlashIcon}
                                size="icon-sm"
                                label={track.hidden ? t('common.unhide') : t('common.hide')}
                                className="opacity-0 group-hover/row:opacity-100"
                                onClick={() => void attempt(call('library.setTrackHidden', { id: track.id, hidden: !track.hidden }))}
                              />
                              {track.source === 'user' && (
                                <IconButton
                                  icon={TrashIcon}
                                  size="icon-sm"
                                  label={t('common.delete')}
                                  className="opacity-0 group-hover/row:opacity-100 hover:text-destructive"
                                  onClick={() => confirmDeleteTrack(track, t)}
                                />
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      </ContextMenuTrigger>
                      <ContextMenuContent className="w-60">
                        <ContextActions items={items} />
                      </ContextMenuContent>
                    </ContextMenu>
                  )
                })}
                <SpacerRow height={virtual.padBottom} />
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  )
}
