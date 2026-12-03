import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import {
  CheckCircleIcon,
  FileAudioIcon,
  FolderOpenIcon,
  MagnifyingGlassIcon,
  UploadSimpleIcon,
  WarningIcon,
  XCircleIcon,
  XIcon
} from '@phosphor-icons/react'
import { TRACK_KINDS, type ImportResult, type ScanItem, type TabTarget, type TrackKind } from '@shared/types'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Input } from '@renderer/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renderer/components/ui/input-group'
import { Progress } from '@renderer/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@renderer/components/ui/select'
import { Separator } from '@renderer/components/ui/separator'
import { Spinner } from '@renderer/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { call } from '../lib/api'
import { formatDuration, text } from '../lib/format'
import { attempt, useStore, type Dialog } from '../lib/store'
import { useRequired } from '../lib/required'
import { codeText } from '../lib/toast'
import { SpacerRow, useVirtualRows } from '../lib/virtual-rows'
import { AppDialog } from './AppDialog'

interface Row {
  item: ScanItem
  include: boolean
  title: string
  kind: TrackKind
  tab: TabTarget
  tags: string[]
}

type Stage = 'pick' | 'scanning' | 'review' | 'importing' | 'done'

const tabKey = (t: TabTarget): string => (t.type === 'existing' ? `e:${t.tabId}` : t.type === 'new' ? `n:${t.name}` : 'none')
const parseTabKey = (key: string): TabTarget =>
  key.startsWith('e:') ? { type: 'existing', tabId: key.slice(2) } : key.startsWith('n:') ? { type: 'new', name: key.slice(2) } : { type: 'none' }

function TagEditor({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [draft, setDraft] = useState('')
  const add = (): void => {
    const parts = draft
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (parts.length > 0) onChange([...new Set([...tags, ...parts])].slice(0, 20))
    setDraft('')
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      add()
    } else if (e.key === 'Backspace' && !draft && tags.length > 0) {
      onChange(tags.slice(0, -1))
    }
  }
  return (
    <InputGroup className="h-auto min-h-8 flex-wrap gap-1 px-1.5 py-1">
      {tags.map((tag) => (
        <Badge key={tag} variant="secondary" className="h-5 gap-0.5 pr-0.5 font-normal">
          {tag}
          <Button variant="ghost" size="icon-xs" className="size-4 rounded-full" aria-label={tag} onClick={() => onChange(tags.filter((x) => x !== tag))}>
            <XIcon className="size-2.5" />
          </Button>
        </Badge>
      ))}
      <InputGroupInput
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onBlur={add}
        placeholder="+ tag"
        className="h-6 min-w-12 flex-1 px-1 text-xs"
      />
    </InputGroup>
  )
}

/** Select that always shows its placeholder: picking an option runs an action instead of storing a value. */
function ActionSelect({ placeholder, onPick, children, className }: { placeholder: string; onPick: (value: string) => void; children: ReactNode; className?: string }) {
  return (
    <Select value="" onValueChange={(v) => v && onPick(v)}>
      <SelectTrigger size="sm" className={cn('text-xs', className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent position="popper">{children}</SelectContent>
    </Select>
  )
}

/**
 * Two-step import: scan the picked files/folders, then a review table where every file has a suggested
 * title, kind, tab and tags. The DM unticks what they do not want, edits anything, and imports.
 */
export function ImportReview({ dialog, onClose }: { dialog: Extract<Dialog, { type: 'import' }>; onClose: () => void }) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const progress = useStore((s) => s.importProgress)
  const [stage, setStage] = useState<Stage>(dialog.paths.length > 0 ? 'scanning' : 'pick')
  const [rows, setRows] = useState<Row[]>([])
  const [roots, setRoots] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const [bulkNewTab, setBulkNewTab] = useState('')
  const [bulkTag, setBulkTag] = useState('')
  const [extraTabNames, setExtraTabNames] = useState<string[]>([])
  const [result, setResult] = useState<ImportResult | null>(null)
  const required = useRequired()

  /** Scans files and folders; `append` adds them to the list already under review instead of replacing it. */
  const scan = async (paths: string[], append = false): Promise<void> => {
    setStage('scanning')
    useStore.getState().setImportProgress(null)
    const res = await attempt(call('library.scan', { paths, fallbackTabId: dialog.tabId }))
    if (!res) {
      setStage(append ? 'review' : 'pick')
      return
    }
    const fresh = res.items.map((item) => ({
      item,
      include: !item.errorCode && !item.duplicateOf,
      title: item.suggestion.title,
      kind: item.suggestion.kind,
      tab: item.suggestion.tab,
      tags: item.suggestion.tags
    }))
    if (append) {
      setRoots((prev) => [...new Set([...prev, ...res.roots])])
      setRows((prev) => {
        const known = new Set(prev.map((r) => r.item.path))
        return [...prev, ...fresh.filter((r) => !known.has(r.item.path))]
      })
    } else {
      setRoots(res.roots)
      setRows(fresh)
    }
    setStage('review')
  }

  useEffect(() => {
    if (dialog.paths.length > 0) void scan(dialog.paths)
    // Scan once, for the paths the dialog was opened with.
  }, [])

  // Files dropped on the window while this dialog is open arrive as new paths on the same dialog.
  const handledPaths = useRef(dialog.paths)
  useEffect(() => {
    if (dialog.paths === handledPaths.current) return
    handledPaths.current = dialog.paths
    if (dialog.paths.length === 0 || stage === 'scanning' || stage === 'importing') return
    void scan(dialog.paths, stage === 'review')
    // Only a new drop should start a scan, not a stage change.
  }, [dialog.paths])

  const pick = async (mode: 'files' | 'folder'): Promise<void> => {
    const picked = await attempt(call('library.pickPaths', { mode }))
    if (picked?.length) await scan(picked)
  }

  const q = filter.trim().toLowerCase()
  const visible = useMemo(
    () =>
      rows.filter(
        (r) =>
          !q ||
          r.title.toLowerCase().includes(q) ||
          r.item.relPath.toLowerCase().includes(q) ||
          r.tags.some((tag) => tag.toLowerCase().includes(q))
      ),
    [rows, q]
  )
  // Every row holds inputs and selects; a folder of a thousand files would otherwise mount thousands of them.
  const virtual = useVirtualRows(visible.length, { rowRem: 4.5, headerRem: 2.5, overscan: 6 })
  const importable = (r: Row): boolean => !r.item.errorCode && !!r.item.hash
  const chosen = rows.filter((r) => r.include && importable(r))
  const shownImportable = visible.filter(importable)
  const shownChecked = shownImportable.filter((r) => r.include).length
  const newTabNames = [...new Set([...rows.flatMap((r) => (r.tab.type === 'new' ? [r.tab.name] : [])), ...extraTabNames])]

  const update = (path: string, patch: Partial<Row>): void => setRows((prev) => prev.map((r) => (r.item.path === path ? { ...r, ...patch } : r)))
  const updateShown = (patch: (r: Row) => Partial<Row>): void => {
    const shown = new Set(visible.filter((r) => r.include).map((r) => r.item.path))
    setRows((prev) => prev.map((r) => (shown.has(r.item.path) ? { ...r, ...patch(r) } : r)))
  }
  const setIncludeShown = (include: boolean): void => {
    const shown = new Set(visible.map((r) => r.item.path))
    setRows((prev) => prev.map((r) => (shown.has(r.item.path) && importable(r) ? { ...r, include } : r)))
  }

  const startImport = async (): Promise<void> => {
    setStage('importing')
    useStore.getState().setImportProgress(null)
    const res = await attempt(
      call('library.importReviewed', {
        items: chosen.map((r) => ({
          path: r.item.path,
          hash: r.item.hash,
          title: r.title.trim() || r.item.suggestion.title,
          kind: r.kind,
          tab: r.kind === 'sfx' ? { type: 'none' as const } : r.tab,
          tags: r.tags
        }))
      })
    )
    if (!res) {
      setStage('review')
      return
    }
    setResult(res)
    setStage('done')
    const firstTab = res.createdTabIds[0]
    if (firstTab) useStore.getState().selectTab(firstTab)
  }

  const busy = stage === 'scanning' || stage === 'importing'
  const tabItems = (
    <>
      {library.tabs.map((tab) => (
        <SelectItem key={tab.id} value={`e:${tab.id}`}>
          {text(tab.name)}
        </SelectItem>
      ))}
      {newTabNames.length > 0 && <SelectSeparator />}
      {newTabNames.map((name) => (
        <SelectItem key={`n:${name}`} value={`n:${name}`}>
          {t('import.newTab', { name })}
        </SelectItem>
      ))}
      <SelectSeparator />
      <SelectItem value="none">{t('import.noTab')}</SelectItem>
    </>
  )
  const kindItems = TRACK_KINDS.map((k) => (
    <SelectItem key={k} value={k}>
      {t(`tracks.kinds.${k}`)}
    </SelectItem>
  ))

  const footer =
    stage === 'review' ? (
      <>
        <span
          className={cn('mr-auto text-xs', required.mark(chosen.length === 0) ? 'font-medium text-destructive' : 'text-muted-foreground')}
          data-invalid={required.mark(chosen.length === 0)}
        >
          {required.mark(chosen.length === 0) ? t('required.files') : t('import.chosen', { count: chosen.length, total: rows.length })}
        </span>
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button onClick={() => (required.check(chosen.length > 0) ? void startImport() : undefined)}>
          {t('import.importCount', { count: chosen.length })}
        </Button>
      </>
    ) : stage === 'importing' ? (
      <Button variant="destructive" onClick={() => void attempt(call('library.cancelImport'))}>
        {t('import.cancelImport')}
      </Button>
    ) : stage === 'done' ? (
      <Button onClick={onClose}>{t('common.done')}</Button>
    ) : (
      <Button variant="secondary" onClick={onClose} disabled={busy}>
        {t('common.cancel')}
      </Button>
    )

  const percent = ((progress?.done ?? 0) / Math.max(1, progress?.total ?? 1)) * 100

  return (
    <AppDialog
      title={roots.length > 0 && stage === 'review' ? t('import.foundIn', { count: rows.length, roots: roots.join(', ') }) : t('import.title')}
      description={stage === 'review' ? t('import.reviewHint') : undefined}
      onClose={busy ? () => undefined : onClose}
      className={stage === 'review' ? 'sm:max-w-[min(1240px,calc(100vw-3rem))]' : undefined}
      footer={footer}
    >
      {stage === 'pick' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <Button size="lg" className="h-20 flex-col gap-1.5 rounded-2xl" onClick={() => void pick('folder')}>
              <FolderOpenIcon className="size-6" />
              {t('import.chooseFolder')}
            </Button>
            <Button size="lg" variant="secondary" className="h-20 flex-col gap-1.5 rounded-2xl" onClick={() => void pick('files')}>
              <FileAudioIcon className="size-6" />
              {t('import.chooseFiles')}
            </Button>
          </div>
          <div
            data-testid="import-drop-zone"
            className="flex flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed border-foreground/15 px-4 py-6 text-center text-sm text-muted-foreground"
          >
            <UploadSimpleIcon className="size-6" />
            {t('import.dropInDialog')}
          </div>
          <div className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
            <p className="text-sm">{t('import.reviewHint')}</p>
            <p>{t('import.formats')}</p>
            <p>{t('import.disclaimer')}</p>
          </div>
        </div>
      )}

      {busy && (
        <div className="space-y-3 py-6">
          <p className="flex items-center gap-2 text-sm">
            <Spinner className="text-primary" />
            {stage === 'scanning'
              ? t('import.scanning', { done: progress?.done ?? 0, total: progress?.total ?? 0 })
              : t('import.progress', { done: progress?.done ?? 0, total: progress?.total ?? chosen.length })}
          </p>
          <Progress value={percent} className="h-1.5" />
          <p className="truncate text-xs text-muted-foreground">{progress?.current}</p>
        </div>
      )}

      {stage === 'review' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl p-2 ring-1 ring-foreground/10">
            <InputGroup className="h-8 w-56">
              <InputGroupAddon>
                <MagnifyingGlassIcon />
              </InputGroupAddon>
              <InputGroupInput className="text-xs" placeholder={t('import.filter')} value={filter} onChange={(e) => setFilter(e.target.value)} />
            </InputGroup>
            <Separator orientation="vertical" className="mx-1 h-5!" />
            <span className="text-xs text-muted-foreground">{t('import.applyToShown')}</span>
            <ActionSelect placeholder={t('import.bulkTab')} className="w-40" onPick={(v) => updateShown(() => ({ tab: parseTabKey(v) }))}>
              {tabItems}
            </ActionSelect>
            <ActionSelect placeholder={t('import.bulkKind')} className="w-32" onPick={(v) => updateShown(() => ({ kind: v as TrackKind }))}>
              {kindItems}
            </ActionSelect>
            <Input
              className="h-8 w-36 text-xs"
              placeholder={t('import.newTabPlaceholder')}
              value={bulkNewTab}
              onChange={(e) => setBulkNewTab(e.target.value)}
              onKeyDown={(e) => {
                const name = bulkNewTab.trim().slice(0, 60)
                if (e.key === 'Enter' && name) {
                  setExtraTabNames((prev) => [...new Set([...prev, name])])
                  updateShown(() => ({ tab: { type: 'new', name } }))
                  setBulkNewTab('')
                }
              }}
            />
            <Input
              className="h-8 w-32 text-xs"
              placeholder={t('import.bulkAddTag')}
              value={bulkTag}
              onChange={(e) => setBulkTag(e.target.value)}
              onKeyDown={(e) => {
                const tag = bulkTag.trim().slice(0, 40)
                if (e.key === 'Enter' && tag) {
                  updateShown((r) => ({ tags: [...new Set([...r.tags, tag])] }))
                  setBulkTag('')
                }
              }}
            />
          </div>

          <div ref={virtual.scrollRef} className="max-h-[calc(100vh-22rem)] min-h-48 overflow-y-auto rounded-2xl ring-1 ring-border">
            <Table className="table-fixed" containerClassName="overflow-visible">
              <TableHeader className="sticky top-0 z-10 bg-popover [&_th]:h-10">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label={t('import.selectAll')}
                      checked={shownChecked === 0 ? false : shownChecked === shownImportable.length ? true : 'indeterminate'}
                      onCheckedChange={(v) => setIncludeShown(v === true)}
                    />
                  </TableHead>
                  <TableHead className="w-[26%]">{t('tracks.title')}</TableHead>
                  <TableHead className="w-28">{t('tracks.kind')}</TableHead>
                  <TableHead className="w-44">{t('import.colTab')}</TableHead>
                  <TableHead>Tag</TableHead>
                  <TableHead className="w-14 text-right">{t('tracks.duration')}</TableHead>
                  <TableHead className="w-[15%]">{t('import.colNote')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <SpacerRow height={virtual.padTop} />
                {virtual.items.map((item) => {
                  const r = visible[item.index]!
                  const disabled = !importable(r)
                  const note = r.item.errorCode ? codeText(r.item.errorCode) : r.item.duplicateOf ? t('import.duplicate') : r.item.suggestion.reason
                  return (
                    <TableRow
                      key={r.item.path}
                      ref={virtual.measure}
                      data-index={item.index}
                      className={cn('align-top', (!r.include || disabled) && 'opacity-50')}
                    >
                      <TableCell className="pt-3.5">
                        <Checkbox
                          aria-label={r.title}
                          checked={r.include && !disabled}
                          disabled={disabled}
                          onCheckedChange={(v) => update(r.item.path, { include: v === true })}
                        />
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <Input className="h-8 text-xs" value={r.title} maxLength={200} onChange={(e) => update(r.item.path, { title: e.target.value })} />
                        <div className="mt-1 truncate px-1 text-[0.6875rem] text-muted-foreground">{r.item.relPath}</div>
                      </TableCell>
                      <TableCell>
                        <Select value={r.kind} onValueChange={(v) => update(r.item.path, { kind: v as TrackKind })}>
                          <SelectTrigger size="sm" className="w-full text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent position="popper">{kindItems}</SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        {r.kind === 'sfx' ? (
                          <p className="px-1 pt-1.5 text-[0.6875rem] whitespace-normal text-muted-foreground">{t('import.sfxNoTab')}</p>
                        ) : (
                          <Select value={tabKey(r.tab)} onValueChange={(v) => update(r.item.path, { tab: parseTabKey(v) })}>
                            <SelectTrigger size="sm" className="w-full text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent position="popper">{tabItems}</SelectContent>
                          </Select>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <TagEditor tags={r.tags} onChange={(tags) => update(r.item.path, { tags })} />
                      </TableCell>
                      <TableCell className="pt-3.5 text-right text-xs text-muted-foreground tabular-nums">{formatDuration(r.item.durationMs)}</TableCell>
                      <TableCell className="pt-3">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className={cn('line-clamp-2 text-[0.6875rem] whitespace-normal', r.item.errorCode ? 'text-destructive' : 'text-muted-foreground')}>
                              {note}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-72">{note}</TooltipContent>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  )
                })}
                <SpacerRow height={virtual.padBottom} />
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">{t('import.disclaimer')}</p>
        </div>
      )}

      {stage === 'done' && result && (
        <div className="space-y-3 text-sm">
          {result.cancelled && (
            <p className="flex items-center gap-2 text-warning">
              <WarningIcon weight="fill" className="size-4" />
              {t('import.cancelled')}
            </p>
          )}
          <p className="flex items-center gap-2">
            <CheckCircleIcon weight="fill" className="size-5 text-success" />
            {t('import.resultImported', { count: result.imported.length })}
          </p>
          {result.duplicates.length > 0 && <p className="pl-7 text-muted-foreground">{t('import.resultDuplicates', { count: result.duplicates.length })}</p>}
          {result.failed.length > 0 && (
            <div>
              <p className="flex items-center gap-2 text-destructive">
                <XCircleIcon weight="fill" className="size-5" />
                {t('import.resultFailed', { count: result.failed.length })}
              </p>
              <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto pl-7 text-xs text-muted-foreground">
                {result.failed.map((f) => (
                  <li key={f.name}>
                    {f.name}: {codeText(f.code)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </AppDialog>
  )
}
