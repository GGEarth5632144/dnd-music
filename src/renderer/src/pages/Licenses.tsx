import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import type { PackCredit } from '@shared/types'
import { call } from '../lib/api'
import { attempt, useStore } from '../lib/store'
import { Button } from '../components/ui'

export function LicensesPage() {
  const { t } = useTranslation()
  const setView = useStore((s) => s.setView)
  const [credits, setCredits] = useState<PackCredit[]>([])

  useEffect(() => {
    void attempt(call('app.getCredits')).then((list) => setCredits(list ?? []))
  }, [])

  const open = (url: string): void => void attempt(call('app.openExternal', { url }))

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-6 p-6">
        <Button icon={ArrowLeft} variant="ghost" onClick={() => setView('settings')}>
          {t('common.back')}
        </Button>
        <h1 className="text-xl font-semibold">{t('licenses.title')}</h1>
        <section className="rounded-2xl border border-line bg-panel p-5">
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-muted uppercase">{t('licenses.pack')}</h2>
          <ul className="space-y-1.5 text-sm">
            {credits.map((c) => (
              <li key={`${c.title}-${c.sourceUrl}`} className="flex items-center justify-between gap-3">
                <span className="truncate">
                  {c.title} <span className="text-muted">· {c.author} · {c.license}</span>
                </span>
                {c.sourceUrl.startsWith('https://') && (
                  <button type="button" className="text-muted hover:text-gold" onClick={() => open(c.sourceUrl)} aria-label={c.sourceUrl}>
                    <ExternalLink className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
        <section className="space-y-2 rounded-2xl border border-line bg-panel p-5 text-sm">
          <h2 className="mb-1 text-sm font-semibold tracking-wide text-muted uppercase">{t('licenses.software')}</h2>
          <p>
            {t('licenses.ffmpeg')}{' '}
            <button type="button" className="text-gold underline" onClick={() => open('https://ffmpeg.org/legal.html')}>
              ffmpeg.org
            </button>
          </p>
          <p>{t('licenses.font')}</p>
          <p>{t('licenses.icons')}</p>
          <p>{t('licenses.libs')}</p>
        </section>
      </div>
    </div>
  )
}
