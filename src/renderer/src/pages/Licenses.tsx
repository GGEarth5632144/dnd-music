import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowSquareOutIcon, CaretLeftIcon } from '@phosphor-icons/react'
import type { PackCredit } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { call } from '../lib/api'
import { attempt, useStore } from '../lib/store'
import { Group, IconButton, Row } from '../components/common'

export function LicensesPage() {
  const { t } = useTranslation()
  const setView = useStore((s) => s.setView)
  const [credits, setCredits] = useState<PackCredit[]>([])

  useEffect(() => {
    void attempt(call('app.getCredits')).then((list) => setCredits(list ?? []))
  }, [])

  const open = (url: string): void => void attempt(call('app.openExternal', { url }))

  return (
    <ScrollArea className="h-full">
      <div className="mx-auto max-w-2xl space-y-6 px-8 pt-2 pb-10">
        <Button variant="ghost" size="sm" className="-ml-2 text-primary hover:text-primary" onClick={() => setView('settings')}>
          <CaretLeftIcon data-icon="inline-start" />
          {t('nav.settings')}
        </Button>
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-tight">{t('licenses.title')}</h1>
        <Group title={t('licenses.pack')}>
          {credits.map((c) => (
            <Row key={`${c.title}-${c.sourceUrl}`} label={c.title} hint={`${c.author} · ${c.license}`}>
              {c.sourceUrl.startsWith('https://') && (
                <IconButton icon={ArrowSquareOutIcon} size="icon-sm" label={c.sourceUrl} onClick={() => open(c.sourceUrl)} />
              )}
            </Row>
          ))}
        </Group>
        <Group title={t('licenses.software')}>
          <Row label="FFmpeg" hint={t('licenses.ffmpeg')}>
            <IconButton icon={ArrowSquareOutIcon} size="icon-sm" label="ffmpeg.org" onClick={() => open('https://ffmpeg.org/legal.html')} />
          </Row>
          <Row label="Inter, Noto Sans Thai" hint={t('licenses.font')} />
          <Row label="Phosphor Icons" hint={t('licenses.icons')} />
          <Row label="shadcn/ui, Radix UI" hint={t('licenses.ui')} />
          <Row label="Electron, React, discord.js" hint={t('licenses.libs')} />
        </Group>
      </div>
    </ScrollArea>
  )
}
