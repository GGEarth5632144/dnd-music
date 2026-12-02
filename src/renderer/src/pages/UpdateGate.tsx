import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { DownloadSimpleIcon, WarningCircleIcon } from '@phosphor-icons/react'
import type { StartupUpdateResult } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { Card, CardContent } from '@renderer/components/ui/card'
import { Progress } from '@renderer/components/ui/progress'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { Spinner } from '@renderer/components/ui/spinner'
import { call } from '../lib/api'
import { attempt, useStore } from '../lib/store'
import appIcon from '../../../../resources/icon.png'

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <div className="app-drag h-12 shrink-0" />
      <div className="flex min-h-0 flex-1 items-center justify-center px-6 pb-12">
        <Card className="w-full max-w-md">
          <CardContent className="flex flex-col items-center px-8 py-4 text-center">
            <img src={appIcon} alt="" className="mb-5 size-16 rounded-2xl" />
            {children}
          </CardContent>
        </Card>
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
        <Spinner className="mb-3 size-5 text-primary" />
        <p className="font-medium">{t('update.checking')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t('update.current', { version: version ?? '' })}</p>
      </Shell>
    )
  }

  if (installing) {
    const failed = update?.status === 'error'
    return (
      <Shell>
        {failed ? (
          <>
            <WarningCircleIcon weight="fill" className="mb-3 size-7 text-destructive" />
            <p className="font-medium">{t('update.failed')}</p>
            <Button className="mt-6" onClick={onDone}>
              {t('update.openApp')}
            </Button>
          </>
        ) : (
          <div className="w-full">
            <p className="font-medium">
              {update?.status === 'downloaded' ? t('update.restarting') : t('update.downloading', { version: result.version })}
            </p>
            <Progress value={update?.percent ?? 0} className="mt-5 h-1.5" />
            <p className="mt-2 text-sm text-muted-foreground tabular-nums">{update?.percent ?? 0}%</p>
          </div>
        )}
      </Shell>
    )
  }

  return (
    <Shell>
      <h1 className="text-xl font-semibold tracking-tight">{t('update.available', { version: result.version })}</h1>
      <p className="mt-1 text-xs text-muted-foreground">{t('update.current', { version: version ?? '' })}</p>
      {result.notes && (
        <div className="mt-5 w-full rounded-2xl bg-card text-left ring-1 ring-foreground/5">
          <p className="px-4 pt-3 text-xs font-medium text-muted-foreground">{t('update.whatsNew')}</p>
          {/* The height limit belongs on the viewport: on the root alone (2.0.1 and 2.1.0) long notes spilled
              out over the buttons and swallowed their clicks. */}
          <ScrollArea data-testid="update-notes" className="overflow-hidden [&>[data-slot=scroll-area-viewport]]:max-h-56">
            <p className="px-4 pt-1 pb-3 text-sm whitespace-pre-wrap">{result.notes}</p>
          </ScrollArea>
        </div>
      )}
      <div className="mt-6 flex w-full gap-2">
        <Button
          data-testid="update-later"
          variant="secondary"
          className="flex-1"
          onClick={() => {
            void attempt(call('update.download'))
            onDone()
          }}
        >
          {t('update.later')}
        </Button>
        <Button
          data-testid="update-now"
          className="flex-1"
          onClick={() => {
            setInstalling(true)
            void attempt(call('update.download'))
          }}
        >
          <DownloadSimpleIcon data-icon="inline-start" />
          {t('update.now')}
        </Button>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{t('update.laterHint')}</p>
    </Shell>
  )
}
