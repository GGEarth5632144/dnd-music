import { useTranslation } from 'react-i18next'
import { Upload } from 'lucide-react'
import type { Track } from '@shared/types'
import { useStore } from '../lib/store'
import { TrackRow } from './TrackRow'
import { IconButton } from './ui'

export function AmbiencePanel() {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const playing = useStore((s) => s.app!.playback.ambience)
  const selectedTabId = useStore((s) => s.selectedTabId)
  const openDialog = useStore((s) => s.openDialog)
  const tab = library.tabs.find((x) => x.id === selectedTabId) ?? null
  const byId = new Map(library.tracks.map((x) => [x.id, x]))

  const inTab = (tab?.trackIds ?? []).map((id) => byId.get(id)).filter((x): x is Track => !!x && x.kind === 'ambience' && !x.hidden)
  // Ambience still running from another tab stays visible so it can be switched off here.
  const fromElsewhere = playing.filter((id) => !inTab.some((x) => x.id === id)).map((id) => byId.get(id)).filter((x): x is Track => !!x)

  return (
    <section className="flex max-h-[45%] min-h-0 flex-col border-b border-line">
      <div className="flex items-center justify-between px-4 pt-3 pb-1">
        <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">{t('tabs.ambience')}</h2>
        {tab && (
          <IconButton
            icon={Upload}
            size="sm"
            label={t('common.import')}
            onClick={() => openDialog({ type: 'import', paths: [], kind: 'ambience', tabId: tab.id })}
          />
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {fromElsewhere.map((track) => (
          <TrackRow key={track.id} track={track} tab={null} />
        ))}
        {inTab.map((track) => (
          <TrackRow key={track.id} track={track} tab={tab} />
        ))}
        {inTab.length === 0 && fromElsewhere.length === 0 && <p className="px-2 py-3 text-sm text-muted">{t('tabs.emptyAmbience')}</p>}
      </div>
    </section>
  )
}
