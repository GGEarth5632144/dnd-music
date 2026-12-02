import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, LoaderCircle, TriangleAlert } from 'lucide-react'
import type { StartupUpdateResult } from '@shared/types'
import { call } from '../lib/api'
import { attempt, useStore } from '../lib/store'
import { Button } from '../components/ui'
import appIcon from '../../../../resources/icon.png'

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl border border-line bg-panel p-8 text-center shadow-2xl">
        <img src={appIcon} alt="" className="mx-auto mb-4 size-16" />
        {children}
      </div>
    </div>
  )
}

/**
 * First screen on every launch: checks GitHub for a newer version (at most 5 s), then either opens the app
 * or offers the update with its release notes. Installing restarts the app, which is safe here because
 * the bot cannot be in a voice channel yet.
 */
export function UpdateGate({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation()
  const update = useStore((s) => s.app?.update)
  const version = useStore((s) => s.app?.appVersion)
  const [result, setResult] = useState<StartupUpdateResult | null>(null)
  const [installing, setInstalling] = useState(false)

  useEffect(() => {
    let cancelled = false
    void call('update.startupCheck')
      .catch(() => ({ status: 'skipped', version: null, notes: '' }) as StartupUpdateResult)
      .then((res) => {
        if (cancelled) return
        if (res.status === 'available') setResult(res)
        else onDone()
      })
    return () => {
      cancelled = true
    }
  }, [onDone])

  // Once the download finishes, install and restart straight away.
  useEffect(() => {
    if (installing && update?.status === 'downloaded') void attempt(call('app.installUpdate'))
  }, [installing, update?.status])

  if (!result) {
    return (
      <Shell>
        <LoaderCircle className="mx-auto mb-3 size-6 animate-spin text-gold" />
        <p className="font-medium">{t('update.checking')}</p>
        <p className="mt-1 text-xs text-muted">{t('update.current', { version: version ?? '' })}</p>
      </Shell>
    )
  }

  if (installing) {
    const failed = update?.status === 'error'
    return (
      <Shell>
        {failed ? (
          <>
            <TriangleAlert className="mx-auto mb-3 size-6 text-danger" />
            <p className="font-medium">{t('update.failed')}</p>
            <Button className="mt-5" variant="primary" onClick={onDone}>
              {t('update.openApp')}
            </Button>
          </>
        ) : (
          <>
            <p className="font-medium">
              {update?.status === 'downloaded' ? t('update.restarting') : t('update.downloading', { version: result.version })}
            </p>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-line">
              <div className="h-full bg-gold transition-all" style={{ width: `${update?.percent ?? 0}%` }} />
            </div>
            <p className="mt-2 text-sm text-muted tabular-nums">{update?.percent ?? 0}%</p>
          </>
        )}
      </Shell>
    )
  }

  return (
    <Shell>
      <h1 className="text-xl font-semibold">{t('update.available', { version: result.version })}</h1>
      <p className="mt-1 text-xs text-muted">{t('update.current', { version: version ?? '' })}</p>
      {result.notes && (
        <div className="mt-5 max-h-56 overflow-y-auto rounded-lg border border-line bg-bg p-4 text-left text-sm whitespace-pre-wrap">
          <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">{t('update.whatsNew')}</p>
          {result.notes}
        </div>
      )}
      <div className="mt-6 flex justify-center gap-2">
        <Button
          onClick={() => {
            void attempt(call('update.download'))
            onDone()
          }}
        >
          {t('update.later')}
        </Button>
        <Button
          variant="primary"
          icon={Download}
          onClick={() => {
            setInstalling(true)
            void attempt(call('update.download'))
          }}
        >
          {t('update.now')}
        </Button>
      </div>
      <p className="mt-3 text-xs text-muted">{t('update.laterHint')}</p>
    </Shell>
  )
}
