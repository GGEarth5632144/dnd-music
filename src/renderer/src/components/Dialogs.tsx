import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, EyeOff, FileAudio, FolderOpen, RotateCcw, Trash } from 'lucide-react'
import {
  QUICK_SLOTS,
  SFX_CATEGORIES,
  TAB_COLORS,
  TRACK_KINDS,
  type ImportResult,
  type SfxCategory,
  type Tab,
  type TrackKind
} from '@shared/types'
import { call } from '../lib/api'
import { cx, formatDuration, text } from '../lib/format'
import { TAB_ICON_LIST } from '../lib/icons'
import { attempt, useStore, type Dialog } from '../lib/store'
import { useCodeText } from './Toasts'
import { Button, Field, Modal, Slider, inputClass } from './ui'

export function Dialogs() {
  const dialog = useStore((s) => s.dialog)
  const close = useStore((s) => s.closeDialog)
  if (!dialog) return null
  switch (dialog.type) {
    case 'import':
      return <ImportDialog dialog={dialog} onClose={close} />
    case 'tab':
      return <TabDialog tabId={dialog.tabId} onClose={close} />
    case 'track':
      return <TrackDialog trackId={dialog.trackId} onClose={close} />
    case 'pad':
      return <PadDialog padId={dialog.padId} onClose={close} />
    case 'confirm':
      return <ConfirmDialog dialog={dialog} onClose={close} />
  }
}

function ConfirmDialog({ dialog, onClose }: { dialog: Extract<Dialog, { type: 'confirm' }>; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <Modal
      title={t('common.confirm')}
      onClose={onClose}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            variant={dialog.danger ? 'danger' : 'primary'}
            onClick={() => {
              onClose()
              void dialog.onConfirm()
            }}
          >
            {t('common.continue')}
          </Button>
        </>
      }
    >
      <p className="text-sm">{dialog.message}</p>
    </Modal>
  )
}

function ImportDialog({ dialog, onClose }: { dialog: Extract<Dialog, { type: 'import' }>; onClose: () => void }) {
  const { t } = useTranslation()
  const codeText = useCodeText()
  const library = useStore((s) => s.library)!
  const lang = useStore((s) => s.app!.language)
  const progress = useStore((s) => s.importProgress)
  const [paths, setPaths] = useState<string[]>(dialog.paths)
  const [kind, setKind] = useState<TrackKind>(dialog.kind)
  const [tabId, setTabId] = useState<string | null>(dialog.tabId)
  const [category, setCategory] = useState<SfxCategory>('other')
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)

  const pick = async (mode: 'files' | 'folder'): Promise<void> => {
    const picked = await attempt(call('library.pickPaths', { mode }))
    if (picked?.length) setPaths((prev) => [...new Set([...prev, ...picked])])
  }

  const start = async (): Promise<void> => {
    setRunning(true)
    useStore.getState().setImportProgress(null)
    const res = await attempt(call('library.import', { paths, kind, tabId: kind === 'sfx' ? null : tabId, sfxCategory: category }))
    setRunning(false)
    if (res) {
      setResult(res)
      if (res.createdTabIds[0]) useStore.getState().selectTab(res.createdTabIds[0])
    }
  }

  return (
    <Modal
      title={t('import.title')}
      onClose={running ? () => undefined : onClose}
      footer={
        result ? (
          <Button variant="primary" onClick={onClose}>
            {t('common.done')}
          </Button>
        ) : (
          <>
            <Button onClick={onClose} disabled={running}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" disabled={paths.length === 0 || running} onClick={() => void start()}>
              {running && progress ? t('import.progress', { done: progress.done, total: progress.total }) : t('import.start')}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-2 text-sm">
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
      ) : (
        <div className="space-y-4">
          <div className="flex gap-2">
            <Button icon={FileAudio} onClick={() => void pick('files')} disabled={running}>
              {t('import.chooseFiles')}
            </Button>
            <Button icon={FolderOpen} onClick={() => void pick('folder')} disabled={running}>
              {t('import.chooseFolder')}
            </Button>
          </div>
          {paths.length > 0 && (
            <div className="rounded-lg border border-line bg-bg p-2">
              <p className="mb-1 text-xs text-muted">{t('import.selected', { count: paths.length })}</p>
              <ul className="max-h-28 overflow-y-auto text-xs">
                {paths.map((p) => (
                  <li key={p} className="truncate" title={p}>
                    {p.split(/[\\/]/).pop()}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Field label={t('import.kind')}>
            <div className="flex gap-2">
              {TRACK_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={cx(
                    'flex-1 rounded-lg border px-3 py-2 text-sm',
                    kind === k ? 'border-gold bg-gold/15 text-gold' : 'border-line text-muted hover:text-text'
                  )}
                >
                  {t(`tracks.kinds.${k}`)}
                </button>
              ))}
            </div>
          </Field>
          {kind === 'sfx' ? (
            <Field label={t('import.sfxCategory')}>
              <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value as SfxCategory)}>
                {SFX_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(`sfx.categories.${c}`)}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label={t('import.targetTab')}>
              <select className={inputClass} value={tabId ?? ''} onChange={(e) => setTabId(e.target.value || null)}>
                <option value="">{t('import.noTab')}</option>
                {library.tabs.map((tab) => (
                  <option key={tab.id} value={tab.id}>
                    {text(tab.name, lang)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <p className="text-xs text-muted">{t('import.formats')}</p>
          <p className="text-xs text-muted">{t('import.disclaimer')}</p>
          {running && progress && (
            <div>
              <div className="h-1.5 overflow-hidden rounded-full bg-line">
                <div className="h-full bg-gold transition-all" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
              </div>
              <p className="mt-1 truncate text-xs text-muted">{progress.current}</p>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

function TabDialog({ tabId, onClose }: { tabId: string | null; onClose: () => void }) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const lang = useStore((s) => s.app!.language)
  const globalCrossfade = useStore((s) => s.settings!.crossfadeMs)
  const openDialog = useStore((s) => s.openDialog)
  const tab: Tab | undefined = tabId ? library.tabs.find((x) => x.id === tabId) : undefined
  const [name, setName] = useState(tab ? text(tab.name, lang) : '')
  const [icon, setIcon] = useState(tab?.icon ?? 'music')
  const [color, setColor] = useState(tab?.color ?? TAB_COLORS[0])
  const [crossfade, setCrossfade] = useState<number | null>(tab?.crossfadeMs ?? null)
  const [ambienceIds, setAmbienceIds] = useState<string[]>(tab?.ambienceIds ?? [])
  const ambienceTracks = tab
    ? tab.trackIds.map((id) => library.tracks.find((x) => x.id === id)).filter((x) => x && x.kind === 'ambience' && !x.hidden)
    : []

  const save = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!trimmed) return
    if (!tab) {
      const created = await attempt(call('tabs.create', { name: trimmed, icon, color }))
      if (created) useStore.getState().selectTab(created.id)
    } else {
      const nameChanged = trimmed !== text(tab.name, lang)
      await attempt(
        call('tabs.update', {
          id: tab.id,
          ...(nameChanged ? { name: trimmed } : {}),
          icon,
          color,
          crossfadeMs: crossfade,
          ambienceIds
        })
      )
    }
    onClose()
  }

  const footerLeft = tab && (
    <div className="mr-auto flex gap-2">
      {tab.source === 'builtin' ? (
        <Button
          icon={RotateCcw}
          variant="ghost"
          onClick={() =>
            openDialog({
              type: 'confirm',
              message: t('tabs.resetConfirm', { name: text(tab.name, lang) }),
              onConfirm: () => void attempt(call('tabs.reset', { id: tab.id }))
            })
          }
        >
          {t('common.reset')}
        </Button>
      ) : (
        <Button
          icon={Trash}
          variant="ghost"
          className="text-danger"
          onClick={() =>
            openDialog({
              type: 'confirm',
              danger: true,
              message: t('tabs.deleteConfirm', { name: text(tab.name, lang) }),
              onConfirm: () => void attempt(call('tabs.delete', { id: tab.id }))
            })
          }
        >
          {t('common.delete')}
        </Button>
      )}
      <Button
        icon={EyeOff}
        variant="ghost"
        onClick={() => {
          void attempt(call('tabs.setHidden', { id: tab.id, hidden: !tab.hidden }))
          onClose()
        }}
      >
        {tab.hidden ? t('common.unhide') : t('common.hide')}
      </Button>
    </div>
  )

  return (
    <Modal
      title={tab ? t('tabs.edit') : t('tabs.new')}
      onClose={onClose}
      footer={
        <>
          {footerLeft}
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!name.trim()} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('tabs.name')}>
          <input className={inputClass} value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t('tabs.icon')}>
          <div className="grid grid-cols-9 gap-1">
            {TAB_ICON_LIST.map(({ name: iconName, Icon }) => (
              <button
                key={iconName}
                type="button"
                onClick={() => setIcon(iconName)}
                className={cx(
                  'flex aspect-square items-center justify-center rounded-lg border',
                  icon === iconName ? 'border-gold bg-gold/15' : 'border-line hover:bg-panel-2'
                )}
              >
                <Icon className="size-4" style={{ color }} />
              </button>
            ))}
          </div>
        </Field>
        <Field label={t('tabs.color')}>
          <div className="flex flex-wrap gap-2">
            {TAB_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                onClick={() => setColor(c)}
                className={cx('size-7 rounded-full border-2', color === c ? 'border-white' : 'border-transparent')}
                style={{ background: c }}
              />
            ))}
          </div>
        </Field>
        {tab && (
          <>
            <Field label={t('tabs.crossfade')} hint={crossfade === null ? t('tabs.crossfadeDefault') : undefined}>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  className="range flex-1"
                  min={0}
                  max={15}
                  step={0.5}
                  value={(crossfade ?? globalCrossfade) / 1000}
                  onChange={(e) => setCrossfade(Math.round(Number(e.target.value) * 1000))}
                />
                <span className="w-12 text-right text-sm tabular-nums">{((crossfade ?? globalCrossfade) / 1000).toFixed(1)}s</span>
                {crossfade !== null && (
                  <Button variant="ghost" onClick={() => setCrossfade(null)}>
                    {t('common.reset')}
                  </Button>
                )}
              </div>
            </Field>
            {ambienceTracks.length > 0 && (
              <Field label={t('tabs.defaultAmbience')}>
                <div className="space-y-1">
                  {ambienceTracks.map((track) => {
                    if (!track) return null
                    const checked = ambienceIds.includes(track.id)
                    return (
                      <label key={track.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!checked && ambienceIds.length >= 3}
                          onChange={() =>
                            setAmbienceIds((prev) => (checked ? prev.filter((id) => id !== track.id) : [...prev, track.id]))
                          }
                        />
                        {track.title}
                      </label>
                    )
                  })}
                </div>
              </Field>
            )}
            {tab.source === 'builtin' && <p className="text-xs text-muted">{t('tabs.builtinNote')}</p>}
          </>
        )}
      </div>
    </Modal>
  )
}

function TrackDialog({ trackId, onClose }: { trackId: string; onClose: () => void }) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const lang = useStore((s) => s.app!.language)
  const track = library.tracks.find((x) => x.id === trackId)
  const initialTabs = library.tabs.filter((tab) => tab.trackIds.includes(trackId)).map((tab) => tab.id)
  const [title, setTitle] = useState(track?.title ?? '')
  const [tags, setTags] = useState(track?.tags.join(', ') ?? '')
  const [volume, setVolume] = useState(track?.volume ?? 1)
  const [tabIds, setTabIds] = useState<string[]>(initialTabs)
  if (!track) return null

  const save = async (): Promise<void> => {
    await attempt(
      call('library.updateTrack', {
        id: track.id,
        title: title.trim() || track.title,
        tags: tags
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        volume
      })
    )
    for (const id of tabIds.filter((x) => !initialTabs.includes(x))) {
      await attempt(call('tabs.addTracks', { tabId: id, trackIds: [track.id] }))
    }
    for (const id of initialTabs.filter((x) => !tabIds.includes(x))) {
      await attempt(call('tabs.removeTrack', { tabId: id, trackId: track.id }))
    }
    onClose()
  }

  return (
    <Modal
      title={t('tracks.edit')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-muted">
          {t(`tracks.kinds.${track.kind}`)} · {formatDuration(track.durationMs)} · {t(`tracks.sources.${track.source}`)}
          {track.author && ` · ${track.author} (${track.license ?? ''})`}
        </p>
        <Field label={t('tracks.title')}>
          <input className={inputClass} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t('tracks.tags')}>
          <input className={inputClass} value={tags} onChange={(e) => setTags(e.target.value)} />
        </Field>
        <Field label={`${t('tracks.volume')} ${Math.round(volume * 100)}%`}>
          <input
            type="range"
            className="range w-full"
            min={0}
            max={200}
            value={Math.round(volume * 100)}
            onChange={(e) => setVolume(Number(e.target.value) / 100)}
          />
        </Field>
        {track.kind !== 'sfx' && (
          <Field label={t('tracks.tabs')}>
            <div className="grid grid-cols-2 gap-1">
              {library.tabs.map((tab) => (
                <label key={tab.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={tabIds.includes(tab.id)}
                    onChange={(e) =>
                      setTabIds((prev) => (e.target.checked ? [...prev, tab.id] : prev.filter((id) => id !== tab.id)))
                    }
                  />
                  <span className="truncate">{text(tab.name, lang)}</span>
                </label>
              ))}
            </div>
          </Field>
        )}
      </div>
    </Modal>
  )
}

function PadDialog({ padId, onClose }: { padId: string; onClose: () => void }) {
  const { t } = useTranslation()
  const lang = useStore((s) => s.app!.language)
  const pad = useStore((s) => s.library!.sfxPads.find((p) => p.id === padId))
  const openDialog = useStore((s) => s.openDialog)
  const [label, setLabel] = useState(pad ? text(pad.label, lang) : '')
  const [category, setCategory] = useState<SfxCategory>(pad?.category ?? 'other')
  const [slot, setSlot] = useState<number | null>(pad?.slot ?? null)
  const [volume, setVolume] = useState(pad?.volume ?? 1)
  if (!pad) return null

  const save = async (): Promise<void> => {
    const trimmed = label.trim()
    await attempt(
      call('sfx.updatePad', {
        id: pad.id,
        ...(trimmed && trimmed !== text(pad.label, lang) ? { label: trimmed } : {}),
        category,
        slot,
        volume
      })
    )
    onClose()
  }

  return (
    <Modal
      title={t('sfx.edit')}
      onClose={onClose}
      footer={
        <>
          <Button
            icon={Trash}
            variant="ghost"
            className="mr-auto text-danger"
            onClick={() =>
              openDialog({
                type: 'confirm',
                danger: true,
                message: t('sfx.deleteConfirm', { label: text(pad.label, lang) }),
                onConfirm: () => void attempt(call('sfx.deletePad', { id: pad.id }))
              })
            }
          >
            {t('common.delete')}
          </Button>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('sfx.label')}>
          <input className={inputClass} value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <Field label={t('sfx.category')}>
          <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value as SfxCategory)}>
            {SFX_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`sfx.categories.${c}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('sfx.slot')} hint={t('sfx.slotHint')}>
          <select className={inputClass} value={slot ?? ''} onChange={(e) => setSlot(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{t('sfx.noSlot')}</option>
            {Array.from({ length: QUICK_SLOTS }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`${t('tracks.volume')} ${Math.round(volume * 100)}%`}>
          <Slider label={t('tracks.volume')} value={volume / 2} className="w-full" onChange={(v) => setVolume(v * 2)} />
        </Field>
      </div>
    </Modal>
  )
}
