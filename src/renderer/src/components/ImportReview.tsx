import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, FileAudio, FolderOpen, LoaderCircle, Search, X } from 'lucide-react'
import { TRACK_KINDS, type ImportResult, type ScanItem, type TabTarget, type TrackKind } from '@shared/types'
import { call } from '../lib/api'
import { cx, formatDuration, text } from '../lib/format'
import { attempt, useStore, type Dialog } from '../lib/store'
import { useCodeText } from './Toasts'
import { Button, Modal, inputClass } from './ui'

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

const fieldBase = 'rounded-md border border-line bg-bg px-2 py-1 text-xs text-text focus:border-gold focus:outline-none'
const smallInput = `w-full ${fieldBase}`
const GRID = 'grid grid-cols-[28px_minmax(170px,2fr)_104px_160px_minmax(170px,2fr)_52px_minmax(110px,1.3fr)] items-center gap-2'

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
    <div className="flex flex-wrap items-center gap-1 rounded-md border border-line bg-bg px-1.5 py-1">
      {tags.map((tag) => (
        <span key={tag} className="inline-flex items-center gap-0.5 rounded bg-panel-2 px-1.5 py-0.5 text-[11px]">
          {tag}
          <button type="button" aria-label={`remove ${tag}`} className="text-muted hover:text-text" onClick={() => onChange(tags.filter((t) => t !== tag))}>
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onBlur={add}
        placeholder="+ tag"
        className="min-w-12 flex-1 bg-transparent text-[11px] text-text placeholder:text-muted/60 focus:outline-none"
      />
    </div>
  )
}

/**
 * Two-step import: scan the picked files/folders, then a review table where every file has a suggested
 * title, kind, tab and tags. The DM unticks what they do not want, edits anything, and imports.
 */
export function ImportReview({ dialog, onClose }: { dialog: Extract<Dialog, { type: 'import' }>; onClose: () => void }) {
  const { t } = useTranslation()
  const codeText = useCodeText()
  const library = useStore((s) => s.library)!
  const lang = useStore((s) => s.app!.language)
  const progress = useStore((s) => s.importProgress)
  const [stage, setStage] = useState<Stage>(dialog.paths.length > 0 ? 'scanning' : 'pick')
  const [rows, setRows] = useState<Row[]>([])
  const [roots, setRoots] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const [bulkNewTab, setBulkNewTab] = useState('')
  const [bulkTag, setBulkTag] = useState('')
  const [extraTabNames, setExtraTabNames] = useState<string[]>([])
  const [result, setResult] = useState<ImportResult | null>(null)

  const scan = async (paths: string[]): Promise<void> => {
    setStage('scanning')
    useStore.getState().setImportProgress(null)
    const res = await attempt(call('library.scan', { paths, fallbackTabId: dialog.tabId }))
    if (!res) {
      setStage('pick')
      return
    }
    setRoots(res.roots)
    setRows(
      res.items.map((item) => ({
        item,
        include: !item.errorCode && !item.duplicateOf,
        title: item.suggestion.title,
        kind: item.suggestion.kind,
        tab: item.suggestion.tab,
        tags: item.suggestion.tags
      }))
    )
    setStage('review')
  }

  useEffect(() => {
    if (dialog.paths.length > 0) void scan(dialog.paths)
    // Scan once, for the paths the dialog was opened with.
  }, [])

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
  const importable = (r: Row): boolean => !r.item.errorCode && !!r.item.hash
  const chosen = rows.filter((r) => r.include && importable(r))
  const newTabNames = [
    ...new Set([...rows.flatMap((r) => (r.tab.type === 'new' ? [r.tab.name] : [])), ...extraTabNames])
  ]

  const update = (path: string, patch: Partial<Row>): void =>
    setRows((prev) => prev.map((r) => (r.item.path === path ? { ...r, ...patch } : r)))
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
  const tabOptions = (
    <>
      {library.tabs.map((tab) => (
        <option key={tab.id} value={`e:${tab.id}`}>
          {text(tab.name, lang)}
        </option>
      ))}
      {newTabNames.map((name) => (
        <option key={`n:${name}`} value={`n:${name}`}>
          {t('import.newTab', { name })}
        </option>
      ))}
      <option value="none">{t('import.noTab')}</option>
    </>
  )

  const footer =
    stage === 'review' ? (
      <>
        <span className="mr-auto self-center text-xs text-muted">{t('import.chosen', { count: chosen.length, total: rows.length })}</span>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={chosen.length === 0} onClick={() => void startImport()}>
          {t('import.importCount', { count: chosen.length })}
        </Button>
      </>
    ) : stage === 'importing' ? (
      <Button variant="danger" onClick={() => void attempt(call('library.cancelImport'))}>
        {t('import.cancelImport')}
      </Button>
    ) : stage === 'done' ? (
      <Button variant="primary" onClick={onClose}>
        {t('common.done')}
      </Button>
    ) : (
      <Button onClick={onClose} disabled={busy}>
        {t('common.cancel')}
      </Button>
    )

  return (
    <Modal
      title={roots.length > 0 ? t('import.foundIn', { count: rows.length, roots: roots.join(', ') }) : t('import.title')}
      onClose={busy ? () => undefined : onClose}
      width={stage === 'review' ? 'max-w-[1180px]' : 'max-w-lg'}
      footer={footer}
    >
      {stage === 'pick' && (
        <div className="space-y-4">
          <div className="flex gap-2">
            <Button icon={FolderOpen} variant="primary" onClick={() => void pick('folder')}>
              {t('import.chooseFolder')}
            </Button>
            <Button icon={FileAudio} onClick={() => void pick('files')}>
              {t('import.chooseFiles')}
            </Button>
          </div>
          <p className="text-sm text-muted">{t('import.reviewHint')}</p>
          <p className="text-xs text-muted">{t('import.formats')}</p>
          <p className="text-xs text-muted">{t('import.disclaimer')}</p>
        </div>
      )}

      {(stage === 'scanning' || stage === 'importing') && (
        <div className="space-y-3 py-4">
          <p className="flex items-center gap-2 text-sm">
            <LoaderCircle className="size-4 animate-spin text-gold" />
            {stage === 'scanning'
              ? t('import.scanning', { done: progress?.done ?? 0, total: progress?.total ?? 0 })
              : t('import.progress', { done: progress?.done ?? 0, total: progress?.total ?? chosen.length })}
          </p>
          <div className="h-1.5 overflow-hidden rounded-full bg-line">
            <div
              className="h-full bg-gold transition-all"
              style={{ width: `${((progress?.done ?? 0) / Math.max(1, progress?.total ?? 1)) * 100}%` }}
            />
          </div>
          <p className="truncate text-xs text-muted">{progress?.current}</p>
        </div>
      )}

      {stage === 'review' && (
        <div className="space-y-3">
          <p className="text-sm text-muted">{t('import.reviewHint')}</p>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-bg p-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted" />
              <input className={`${inputClass} py-1.5 pl-8 text-xs`} placeholder={t('import.filter')} value={filter} onChange={(e) => setFilter(e.target.value)} />
            </div>
            <Button className="px-2 py-1.5 text-xs" onClick={() => setIncludeShown(true)}>
              {t('import.selectAll')}
            </Button>
            <Button className="px-2 py-1.5 text-xs" onClick={() => setIncludeShown(false)}>
              {t('import.selectNone')}
            </Button>
            <span className="mx-1 h-5 w-px bg-line" />
            <span className="text-xs text-muted">{t('import.applyToShown')}</span>
            <select
              className={`${fieldBase} w-36`}
              value=""
              onChange={(e) => e.target.value && updateShown(() => ({ tab: parseTabKey(e.target.value) }))}
            >
              <option value="">{t('import.bulkTab')}</option>
              {tabOptions}
            </select>
            <select
              className={`${fieldBase} w-28`}
              value=""
              onChange={(e) => e.target.value && updateShown(() => ({ kind: e.target.value as TrackKind }))}
            >
              <option value="">{t('import.bulkKind')}</option>
              {TRACK_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`tracks.kinds.${k}`)}
                </option>
              ))}
            </select>
            <input
              className={`${fieldBase} w-32`}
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
            <input
              className={`${fieldBase} w-28`}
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

          <div className="overflow-x-auto rounded-xl border border-line">
            <div className={cx(GRID, 'sticky top-0 border-b border-line bg-panel-2 px-2 py-2 text-[11px] text-muted')}>
              <span />
              <span>{t('tracks.title')}</span>
              <span>{t('tracks.kind')}</span>
              <span>{t('import.colTab')}</span>
              <span>Tag</span>
              <span>{t('tracks.duration')}</span>
              <span>{t('import.colNote')}</span>
            </div>
            <div className="max-h-[52vh] overflow-y-auto">
              {visible.map((r) => {
                const disabled = !importable(r)
                return (
                  <div
                    key={r.item.path}
                    className={cx(GRID, 'border-b border-line/50 px-2 py-1.5', (!r.include || disabled) && 'opacity-45')}
                  >
                    <input
                      type="checkbox"
                      aria-label={r.title}
                      checked={r.include && !disabled}
                      disabled={disabled}
                      onChange={(e) => update(r.item.path, { include: e.target.checked })}
                    />
                    <div className="min-w-0">
                      <input className={smallInput} value={r.title} maxLength={200} onChange={(e) => update(r.item.path, { title: e.target.value })} />
                      <div className="mt-0.5 truncate text-[10px] text-muted" title={r.item.relPath}>
                        {r.item.relPath}
                      </div>
                    </div>
                    <select className={smallInput} value={r.kind} onChange={(e) => update(r.item.path, { kind: e.target.value as TrackKind })}>
                      {TRACK_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {t(`tracks.kinds.${k}`)}
                        </option>
                      ))}
                    </select>
                    <select
                      className={smallInput}
                      value={r.kind === 'sfx' ? 'none' : tabKey(r.tab)}
                      disabled={r.kind === 'sfx'}
                      title={r.kind === 'sfx' ? t('import.sfxNoTab') : undefined}
                      onChange={(e) => update(r.item.path, { tab: parseTabKey(e.target.value) })}
                    >
                      {tabOptions}
                    </select>
                    <TagEditor tags={r.tags} onChange={(tags) => update(r.item.path, { tags })} />
                    <span className="text-xs text-muted tabular-nums">{formatDuration(r.item.durationMs)}</span>
                    <span
                      className={cx('truncate text-[11px]', r.item.errorCode ? 'text-danger' : 'text-muted')}
                      title={r.item.errorCode ? codeText(r.item.errorCode) : r.item.duplicateOf ? t('import.duplicate') : r.item.suggestion.reason}
                    >
                      {r.item.errorCode ? codeText(r.item.errorCode) : r.item.duplicateOf ? t('import.duplicate') : r.item.suggestion.reason}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
          <p className="text-xs text-muted">{t('import.disclaimer')}</p>
        </div>
      )}

      {stage === 'done' && result && (
        <div className="space-y-2 text-sm">
          {result.cancelled && <p className="text-gold">{t('import.cancelled')}</p>}
          <p className="flex items-center gap-2 text-ok">
            <Check className="size-4" />
            {t('import.resultImported', { count: result.imported.length })}
          </p>
          {result.duplicates.length > 0 && <p className="text-muted">{t('import.resultDuplicates', { count: result.duplicates.length })}</p>}
          {result.failed.length > 0 && (
            <div>
              <p className="text-danger">{t('import.resultFailed', { count: result.failed.length })}</p>
              <ul className="mt-1 max-h-40 overflow-y-auto text-xs text-muted">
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
    </Modal>
  )
}
