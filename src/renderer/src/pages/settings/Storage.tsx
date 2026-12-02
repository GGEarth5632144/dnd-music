import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArchiveIcon,
  ArrowCounterClockwiseIcon,
  CheckCircleIcon,
  DownloadSimpleIcon,
  FolderOpenIcon,
  HardDrivesIcon,
  ScrollIcon,
  TruckIcon,
  UploadSimpleIcon,
  WarningIcon,
  XCircleIcon
} from '@phosphor-icons/react'
import type { BackupInfo, LibraryLocation, LibraryMoveProgress, TransferProgress } from '@shared/types'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle
} from '@renderer/components/ui/alert-dialog'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Progress } from '@renderer/components/ui/progress'
import { Spinner } from '@renderer/components/ui/spinner'
import { Switch } from '@renderer/components/ui/switch'
import { ApiError, call, subscribe } from '../../lib/api'
import { formatBytes } from '../../lib/format'
import { attempt, succeeded, useStore } from '../../lib/store'
import { codeText } from '../../lib/toast'
import { Group, Row } from '../../components/common'

/** Copying needs the library size plus a small margin free on the target drive (same rule as the main process). */
const needsBytes = (size: number): number => size * 1.05 + 50 * 1024 * 1024

type MoveState =
  | { stage: 'idle' }
  | { stage: 'confirm'; path: string; freeBytes: number | null; back: boolean }
  | { stage: 'moving'; path: string; progress: LibraryMoveProgress | null }
  | { stage: 'failed'; message: string }

type TransferState = { kind: 'export' | 'import' | 'restore'; progress: TransferProgress | null } | null

/**
 * Backups (made automatically before each update, or by hand) and moving a whole setup to another PC as one
 * .dndmusic file. Restoring or importing replaces the current data, so both ask first and keep a backup of it.
 */
function DataSection() {
  const { t } = useTranslation()
  const lang = useStore((s) => s.app!.language)
  const openDialog = useStore((s) => s.openDialog)
  const [backups, setBackups] = useState<BackupInfo[] | null>(null)
  const [includeAudio, setIncludeAudio] = useState(true)
  const [transfer, setTransfer] = useState<TransferState>(null)
  const [restarting, setRestarting] = useState(false)

  const refresh = useCallback(() => {
    void attempt(call('backups.list')).then((list) => list && setBackups(list))
  }, [])
  useEffect(refresh, [refresh])
  useEffect(() => subscribe('transfer.progress', (progress) => setTransfer((prev) => (prev ? { ...prev, progress } : prev))), [])

  const version = (v: string): string => (v === 'older' ? t('settings.data.olderVersion') : v)
  const when = (ms: number): string =>
    new Date(ms).toLocaleString(lang === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })

  const backupNow = async (): Promise<void> => {
    if (await attempt(call('backups.create'))) refresh()
  }

  const restore = (backup: BackupInfo): void =>
    openDialog({
      type: 'confirm',
      danger: true,
      confirmLabel: t('settings.data.restore'),
      message: t('settings.data.restoreConfirm', { date: when(backup.createdAt) }),
      onConfirm: () => {
        setTransfer({ kind: 'restore', progress: null })
        void succeeded(call('backups.restore', { id: backup.id })).then((ok) => {
          if (ok) setRestarting(true)
          else setTransfer(null)
        })
      }
    })

  const exportSetup = async (): Promise<void> => {
    setTransfer({ kind: 'export', progress: null })
    const path = await attempt(call('data.export', { includeAudio }))
    setTransfer(null)
    if (path) useStore.getState().pushToast({ level: 'success', code: 'ui.settings.data.exported', params: { path } })
  }

  const importSetup = (): void =>
    openDialog({
      type: 'confirm',
      danger: true,
      confirmLabel: t('settings.data.importButton'),
      message: t('settings.data.importConfirm'),
      onConfirm: () => {
        setTransfer({ kind: 'import', progress: null })
        void attempt(call('data.import')).then((done) => {
          if (done) setRestarting(true)
          else setTransfer(null)
        })
      }
    })

  const busy = transfer !== null || restarting
  const percent = transfer?.progress ? (transfer.progress.done / Math.max(1, transfer.progress.total)) * 100 : 0

  return (
    <div className="space-y-8" data-testid="settings-data">
      <Group title={t('settings.data.backupsTitle')} footer={t('settings.data.backupsHint')}>
        <Row label={t('settings.data.backupNow')} hint={t('settings.data.backupNowHint')}>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void backupNow()}>
            <ArchiveIcon data-icon="inline-start" />
            {t('settings.data.backupButton')}
          </Button>
        </Row>
        {backups === null ? (
          <Row label={<Spinner className="size-3" />} />
        ) : backups.length === 0 ? (
          <Row label={<span className="text-muted-foreground">{t('settings.data.noBackups')}</span>} />
        ) : (
          backups.map((backup) => (
            <Row
              key={backup.id}
              label={
                <span className="flex items-center gap-2">
                  {when(backup.createdAt)}
                  <Badge variant="secondary">{t(`settings.data.reasons.${backup.reason}`, { version: version(backup.appVersion) })}</Badge>
                </span>
              }
              hint={t('settings.data.backupContents', { tracks: backup.trackCount, scenes: backup.sceneCount, version: version(backup.appVersion) })}
            >
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => restore(backup)}>
                <ArrowCounterClockwiseIcon data-icon="inline-start" />
                {t('settings.data.restore')}
              </Button>
            </Row>
          ))
        )}
      </Group>

      <Group title={t('settings.data.transferTitle')} footer={t('settings.data.transferHint')}>
        <Row label={t('settings.data.includeAudio')} hint={t('settings.data.includeAudioHint')}>
          <Switch checked={includeAudio} disabled={busy} onCheckedChange={setIncludeAudio} />
        </Row>
        <Row label={t('settings.data.exportLabel')} hint={t('settings.data.exportHint')}>
          <Button size="sm" disabled={busy} onClick={() => void exportSetup()}>
            <DownloadSimpleIcon data-icon="inline-start" />
            {t('settings.data.exportButton')}
          </Button>
        </Row>
        <Row label={t('settings.data.importLabel')} hint={t('settings.data.importHint')}>
          <Button variant="secondary" size="sm" disabled={busy} onClick={importSetup}>
            <UploadSimpleIcon data-icon="inline-start" />
            {t('settings.data.importButton')}
          </Button>
        </Row>
        {(transfer || restarting) && (
          <Row
            label={
              <span className="flex items-center gap-2">
                <Spinner className="size-3.5" />
                {restarting ? t('settings.data.restarting') : t(`settings.data.working.${transfer!.kind}`)}
              </span>
            }
            hint={restarting ? t('settings.storage.doNotClose') : undefined}
          >
            {transfer?.progress && !restarting && <Progress value={percent} className="h-1.5 w-40" />}
          </Row>
        )}
      </Group>
    </div>
  )
}

export function StorageSection() {
  const { t } = useTranslation()
  const [location, setLocation] = useState<LibraryLocation | null>(null)
  const [move, setMove] = useState<MoveState>({ stage: 'idle' })

  const refresh = useCallback(() => {
    void attempt(call('library.location')).then((loc) => loc && setLocation(loc))
  }, [])
  useEffect(refresh, [refresh])

  useEffect(
    () =>
      subscribe('library.moveProgress', (progress) => {
        if (progress.phase === 'error') {
          setMove({ stage: 'failed', message: codeText(progress.errorCode ?? 'library.moveFailed') })
          return
        }
        setMove((prev) => (prev.stage === 'moving' ? { ...prev, progress } : prev))
      }),
    []
  )

  const pick = async (): Promise<void> => {
    const picked = await attempt(call('library.pickNewLocation'))
    if (picked) setMove({ stage: 'confirm', path: picked.path, freeBytes: picked.freeBytes, back: false })
  }

  const start = async (state: Extract<MoveState, { stage: 'confirm' }>): Promise<void> => {
    setMove({ stage: 'moving', path: state.path, progress: null })
    try {
      // Resolves when the copy is finished; the app then restarts itself from the new folder.
      await (state.back ? call('library.resetLocation') : call('library.moveTo', { path: state.path }))
    } catch (error) {
      const message = error instanceof ApiError ? codeText(error.code, error.params) : codeText('library.moveFailed')
      setMove({ stage: 'failed', message })
      refresh()
    }
  }

  const size = location?.sizeBytes ?? 0
  const confirm = move.stage === 'confirm' ? move : null
  const tooSmall = !!confirm && confirm.freeBytes !== null && confirm.freeBytes < needsBytes(size)
  const progress = move.stage === 'moving' ? move.progress : null
  const percent = progress ? (progress.bytesDone / Math.max(1, progress.bytesTotal)) * 100 : 0

  return (
    <div className="space-y-8">
      <Group title={t('settings.storage.libraryTitle')} footer={t('settings.backupHint')}>
        <Row
          label={
            <span className="flex items-center gap-2">
              {t('settings.storage.location')}
              {location?.isDefault && <Badge variant="secondary">{t('settings.storage.default')}</Badge>}
            </span>
          }
          hint={location ? <span className="break-all select-text">{location.path}</span> : <Spinner className="mt-1 size-3" />}
        >
          <Button variant="secondary" size="sm" onClick={() => void attempt(call('app.openFolder', { which: 'library' }))}>
            <FolderOpenIcon data-icon="inline-start" />
            {t('common.open')}
          </Button>
        </Row>
        <Row label={t('settings.storage.size')}>
          <span className="text-[0.8125rem] text-muted-foreground tabular-nums">
            {location ? t('settings.storage.sizeValue', { size: formatBytes(location.sizeBytes), count: location.fileCount }) : '-'}
          </span>
        </Row>
        <Row label={t('settings.storage.free')}>
          <span className="text-[0.8125rem] text-muted-foreground tabular-nums">{location ? formatBytes(location.freeBytes) : '-'}</span>
        </Row>
      </Group>

      <Group title={t('settings.storage.moveTitle')} footer={t('settings.storage.moveHint')}>
        <Row label={t('settings.storage.moveLabel')} hint={t('settings.storage.moveLabelHint')}>
          <Button size="sm" disabled={!location} onClick={() => void pick()}>
            <TruckIcon data-icon="inline-start" />
            {t('settings.storage.moveButton')}
          </Button>
        </Row>
        {location && !location.isDefault && (
          <Row label={t('settings.storage.moveBack')} hint={t('settings.storage.moveBackHint')}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setMove({ stage: 'confirm', path: t('settings.storage.defaultFolder'), freeBytes: null, back: true })}
            >
              <ArrowCounterClockwiseIcon data-icon="inline-start" />
              {t('settings.storage.moveBackButton')}
            </Button>
          </Row>
        )}
      </Group>

      <DataSection />

      <Group title={t('settings.storage.logsTitle')}>
        <Row label={t('settings.openLogs')} hint={t('settings.storage.logsHint')}>
          <Button variant="secondary" size="sm" onClick={() => void attempt(call('app.openFolder', { which: 'logs' }))}>
            <ScrollIcon data-icon="inline-start" />
            {t('common.open')}
          </Button>
        </Row>
      </Group>

      <AlertDialog open={move.stage !== 'idle'} onOpenChange={(open) => !open && move.stage !== 'moving' && setMove({ stage: 'idle' })}>
        <AlertDialogContent>
          {confirm && (
            <>
              <AlertDialogHeader>
                <AlertDialogMedia className="bg-primary/15 text-primary">
                  <HardDrivesIcon />
                </AlertDialogMedia>
                <AlertDialogTitle>{t('settings.storage.confirmTitle')}</AlertDialogTitle>
                <AlertDialogDescription className="space-y-2">
                  <span className="block break-all text-foreground">{confirm.path}</span>
                  <span className="block">
                    {t('settings.storage.confirmSize', {
                      size: formatBytes(size),
                      free: confirm.freeBytes === null ? '-' : formatBytes(confirm.freeBytes)
                    })}
                  </span>
                  <span className="block">{t('settings.storage.confirmRestart')}</span>
                  {tooSmall && (
                    <span className="flex items-center gap-1.5 text-destructive">
                      <WarningIcon weight="fill" />
                      {t('settings.storage.notEnoughSpace')}
                    </span>
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel variant="secondary">{t('common.cancel')}</AlertDialogCancel>
                <AlertDialogAction
                  disabled={tooSmall}
                  onClick={(e) => {
                    e.preventDefault()
                    void start(confirm)
                  }}
                >
                  {t('settings.storage.confirmMove')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}

          {move.stage === 'moving' && (
            <>
              <AlertDialogHeader>
                <AlertDialogMedia className="bg-primary/15 text-primary">
                  {progress?.phase === 'done' ? <CheckCircleIcon weight="fill" /> : <Spinner />}
                </AlertDialogMedia>
                <AlertDialogTitle>
                  {progress?.phase === 'done' ? t('settings.storage.restarting') : t(`settings.storage.phases.${progress?.phase ?? 'copy'}`)}
                </AlertDialogTitle>
                <AlertDialogDescription>{t('settings.storage.doNotClose')}</AlertDialogDescription>
              </AlertDialogHeader>
              <div className="space-y-1.5">
                <Progress value={progress?.phase === 'done' ? 100 : percent} className="h-1.5" />
                <p className="text-xs text-muted-foreground tabular-nums">
                  {progress
                    ? `${formatBytes(progress.bytesDone)} / ${formatBytes(progress.bytesTotal)} · ${progress.done}/${progress.total}`
                    : t('settings.storage.preparing')}
                </p>
              </div>
            </>
          )}

          {move.stage === 'failed' && (
            <>
              <AlertDialogHeader>
                <AlertDialogMedia className="bg-destructive/15 text-destructive">
                  <XCircleIcon weight="fill" />
                </AlertDialogMedia>
                <AlertDialogTitle>{t('settings.storage.failedTitle')}</AlertDialogTitle>
                <AlertDialogDescription>{move.message}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel variant="secondary">{t('common.close')}</AlertDialogCancel>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
