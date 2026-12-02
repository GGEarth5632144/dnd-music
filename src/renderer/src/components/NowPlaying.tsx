import { useTranslation } from 'react-i18next'
import { OctagonX, Pause, Play, SkipForward, Square, TriangleAlert, X } from 'lucide-react'
import { BUSES, type Bus } from '@shared/types'
import { call } from '../lib/api'
import { cx, formatDuration, text } from '../lib/format'
import { attempt, useStore } from '../lib/store'
import { IconButton, Slider } from './ui'

export function VolumeSliders({ buses = BUSES }: { buses?: readonly Bus[] }) {
  const { t } = useTranslation()
  const volumes = useStore((s) => s.app!.playback.volumes)
  return (
    <div className="flex items-center gap-4">
      {buses.map((bus) => (
        <label key={bus} className="flex flex-col gap-1 text-[11px] text-muted">
          <span>{t(`player.${bus}`)}</span>
          <Slider
            label={t(`player.${bus}`)}
            value={volumes[bus]}
            className="w-20"
            onChange={(value) => void attempt(call('playback.setVolume', { bus, value }))}
          />
        </label>
      ))}
    </div>
  )
}

export function Transport({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const { t } = useTranslation()
  const playback = useStore((s) => s.app!.playback)
  return (
    <div className="flex items-center gap-1">
      <IconButton
        icon={playback.paused ? Play : Pause}
        label={playback.paused ? t('common.resume') : t('common.pause')}
        size={size}
        active={playback.paused}
        onClick={() => void attempt(call(playback.paused ? 'playback.resume' : 'playback.pause'))}
      />
      <IconButton
        icon={SkipForward}
        label={t('common.next')}
        size={size}
        disabled={!playback.music}
        onClick={() => void attempt(call('playback.next'))}
      />
      <IconButton
        icon={Square}
        label={t('common.stop')}
        size={size}
        disabled={!playback.music}
        onClick={() => void attempt(call('playback.stop'))}
      />
      <IconButton
        icon={OctagonX}
        label={`${t('common.panic')} (Shift+Esc)`}
        size={size}
        className="text-danger hover:bg-danger/15 hover:text-danger"
        onClick={() => void attempt(call('playback.panic'))}
      />
    </div>
  )
}

export function NowPlayingInfo() {
  const { t } = useTranslation()
  const app = useStore((s) => s.app)!
  const library = useStore((s) => s.library)!
  const { music, activeTabId, paused } = app.playback
  const track = music ? library.tracks.find((x) => x.id === music.trackId) : undefined
  const tab = activeTabId ? library.tabs.find((x) => x.id === activeTabId) : undefined
  const progress = music ? Math.min(1, music.positionMs / Math.max(1, music.durationMs)) : 0
  const notInVoice = app.voice.status === 'disconnected' && (music !== null || app.playback.ambience.length > 0)

  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2 text-sm">
        {music && (
          <span className={cx('eq', paused && 'paused')}>
            <span />
            <span />
            <span />
          </span>
        )}
        <span className="truncate font-medium">{track?.title ?? t('player.nothing')}</span>
        {tab && <span className="truncate text-xs text-muted">· {text(tab.name, app.language)}</span>}
        {paused && <span className="rounded bg-panel-2 px-1.5 text-xs text-muted">{t('player.paused')}</span>}
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted tabular-nums">
        <span>{formatDuration(music?.positionMs ?? 0)}</span>
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-gold transition-[width] duration-500" style={{ width: `${progress * 100}%` }} />
        </div>
        <span>{formatDuration(music?.durationMs ?? 0)}</span>
      </div>
      {app.playback.ambience.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {app.playback.ambience.map((id) => (
            <button
              key={id}
              type="button"
              title={t('common.stop')}
              onClick={() => void attempt(call('playback.toggleAmbience', { trackId: id }))}
              className="inline-flex max-w-48 items-center gap-1 rounded-full bg-panel-2 px-2 py-0.5 text-[11px] text-muted hover:text-text"
            >
              <span className="truncate">{library.tracks.find((x) => x.id === id)?.title ?? '...'}</span>
              <X className="size-3 shrink-0" />
            </button>
          ))}
        </div>
      )}
      {notInVoice && (
        <p className="mt-1 flex items-center gap-1 text-[11px] text-gold">
          <TriangleAlert className="size-3" />
          {t('player.notInVoiceWarning')}
        </p>
      )}
    </div>
  )
}

export function NowPlaying() {
  return (
    <footer className="flex min-h-20 shrink-0 py-2 items-center gap-6 border-t border-line bg-panel px-5">
      <NowPlayingInfo />
      <Transport size="lg" />
      <VolumeSliders />
    </footer>
  )
}
