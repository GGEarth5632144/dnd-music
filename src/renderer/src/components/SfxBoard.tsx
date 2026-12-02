import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Pencil, Upload } from 'lucide-react'
import { SFX_CATEGORIES, type SfxCategory, type SfxPad } from '@shared/types'
import { call } from '../lib/api'
import { cx, text } from '../lib/format'
import { attempt, useStore } from '../lib/store'
import { IconButton } from './ui'

const PAGE_SIZE = 12

function Pad({ pad, compact }: { pad: SfxPad; compact?: boolean }) {
  const { t } = useTranslation()
  const lang = useStore((s) => s.app!.language)
  const active = useStore((s) => s.app!.playback.sfx.includes(pad.id))
  const openDialog = useStore((s) => s.openDialog)
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={() => void attempt(call('playback.triggerSfx', { padId: pad.id }))}
        onContextMenu={(e) => {
          e.preventDefault()
          openDialog({ type: 'pad', padId: pad.id })
        }}
        className={cx(
          'flex w-full flex-col items-start justify-between rounded-xl border px-3 py-2 text-left text-sm transition-all active:scale-95',
          compact ? 'h-14' : 'h-16',
          active ? 'border-gold bg-gold/20 text-gold' : 'border-line bg-panel-2 hover:border-gold/60'
        )}
      >
        <span className="line-clamp-2 leading-tight font-medium">{text(pad.label, lang)}</span>
        {pad.slot !== null && <span className="rounded bg-bg/60 px-1.5 text-[10px] text-muted">{pad.slot}</span>}
      </button>
      <IconButton
        icon={Pencil}
        size="sm"
        label={t('sfx.edit')}
        className="absolute top-1 right-1 opacity-0 group-hover:opacity-100"
        onClick={() => openDialog({ type: 'pad', padId: pad.id })}
      />
    </div>
  )
}

export function SfxBoard({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation()
  // Select the stable array from the store and filter outside the selector (a new array per call would re-render forever).
  const allPads = useStore((s) => s.library!.sfxPads)
  const pads = allPads.filter((p) => !p.hidden)
  const openDialog = useStore((s) => s.openDialog)
  const [category, setCategory] = useState<SfxCategory | 'all'>('all')
  const [page, setPage] = useState(0)

  const present = SFX_CATEGORIES.filter((c) => pads.some((p) => p.category === c))
  const filtered = category === 'all' ? pads : pads.filter((p) => p.category === category)
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  const shown = filtered.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE)

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-4 pt-3 pb-2">
        <h2 className="text-xs font-semibold tracking-wide text-muted uppercase" title={t('sfx.slotHint')}>
          {t('sfx.title')}
        </h2>
        <IconButton
          icon={Upload}
          size="sm"
          label={t('common.import')}
          onClick={() => openDialog({ type: 'import', paths: [], kind: 'sfx', tabId: null })}
        />
      </div>
      {present.length > 1 && (
        <div className="flex flex-wrap gap-1 px-4 pb-2">
          {(['all', ...present] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setCategory(c)
                setPage(0)
              }}
              className={cx(
                'rounded-full px-2.5 py-1 text-xs transition-colors',
                category === c ? 'bg-gold text-ink' : 'bg-panel-2 text-muted hover:text-text'
              )}
            >
              {t(`sfx.categories.${c}`)}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        {shown.length === 0 ? (
          <p className="py-3 text-sm text-muted">{t('sfx.empty')}</p>
        ) : (
          <div className={cx('grid gap-2', compact ? 'grid-cols-3' : 'grid-cols-2 xl:grid-cols-3')}>
            {shown.map((pad) => (
              <Pad key={pad.id} pad={pad} compact={compact} />
            ))}
          </div>
        )}
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-center gap-2 pb-2 text-xs text-muted">
          <IconButton icon={ChevronLeft} size="sm" label="prev" disabled={current === 0} onClick={() => setPage(current - 1)} />
          {current + 1} / {pages}
          <IconButton icon={ChevronRight} size="sm" label="next" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} />
        </div>
      )}
    </section>
  )
}
