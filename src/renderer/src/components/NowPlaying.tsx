import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import {
  LightningIcon,
  MusicNotesIcon,
  PauseIcon,
  PlayIcon,
  SkipForwardIcon,
  SlidersHorizontalIcon,
  SpeakerHighIcon,
  SpeakerSimpleSlashIcon,
  StopIcon,
  WarningIcon,
  WavesIcon,
  XIcon,
  type Icon
} from '@phosphor-icons/react'
import { BUSES, type Bus } from '@shared/types'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@renderer/components/ui/popover'
import { Progress } from '@renderer/components/ui/progress'
import { Slider } from '@renderer/components/ui/slider'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { call } from '../lib/api'
import { formatDuration, text } from '../lib/format'
import { tabIcon } from '../lib/icons'
import { attempt, useStore } from '../lib/store'
import { Equalizer, IconButton } from './common'

const BUS_ICONS: Record<Bus, Icon> = {
  master: SpeakerHighIcon,
  music: MusicNotesIcon,
  ambience: WavesIcon,
  sfx: LightningIcon
}

function setVolume(bus: Bus, value: number): void {
  void attempt(call('playback.setVolume', { bus, value }))
}

/** One bus fader: icon with the bus name as tooltip, then a thin Apple-style slider. */
export function BusSlider({ bus, className }: { bus: Bus; className?: string }) {
  const { t } = useTranslation()
  const value = useStore((s) => s.app!.playback.volumes[bus])
  const BusIcon = BUS_ICONS[bus]
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Tooltip>
        <TooltipTrigger asChild>
          <BusIcon className="size-4 shrink-0 text-muted-foreground" />
        </TooltipTrigger>
        <TooltipContent>
          {t(`player.${bus}`)} {Math.round(value * 100)}%
        </TooltipContent>
      </Tooltip>
      <Slider
        aria-label={t(`player.${bus}`)}
        min={0}
        max={100}
        step={1}
        value={[Math.round(value * 100)]}
        onValueChange={([v]) => setVolume(bus, (v ?? 0) / 100)}
      />
    </div>
  )
}

/** All four faders with labels and percentages, opened from the mixer button. */
export function MixerPopover() {
  const { t } = useTranslation()
  const volumes = useStore((s) => s.app!.playback.volumes)
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={t('player.mixer')}>
              <SlidersHorizontalIcon />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{t('player.mixer')}</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" side="top" className="w-72">
        <PopoverHeader>
          <PopoverTitle>{t('player.mixer')}</PopoverTitle>
        </PopoverHeader>
        <div className="space-y-4">
          {BUSES.map((bus) => (
            <div key={bus} className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span>{t(`player.${bus}`)}</span>
                <span className="text-muted-foreground tabular-nums">{Math.round(volumes[bus] * 100)}%</span>
              </div>
              <BusSlider bus={bus} />
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function Transport({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const { t } = useTranslation()
  const playback = useStore((s) => s.app!.playback)
  const pauseKey = useStore((s) => s.settings!.hotkeys.pause)
  const big = size === 'lg'
  // With nothing playing there is nothing to pause: show a disabled Play instead of an active-looking Pause.
  const idle = !playback.music && playback.ambience.length === 0
  return (
    <div className="flex items-center gap-1.5">
      <IconButton
        icon={StopIcon}
        size={big ? 'icon' : 'icon-sm'}
        weight="fill"
        label={t('common.stop')}
        disabled={!playback.music}
        onClick={() => void attempt(call('playback.stop'))}
      />
      <IconButton
        icon={playback.paused || idle ? PlayIcon : PauseIcon}
        variant="default"
        weight="fill"
        size={big ? 'icon-lg' : 'icon'}
        disabled={idle}
        label={playback.paused ? t('common.resume') : t('common.pause')}
        shortcut={pauseKey}
        onClick={() => void attempt(call(playback.paused ? 'playback.resume' : 'playback.pause'))}
      />
      <IconButton
        icon={SkipForwardIcon}
        size={big ? 'icon' : 'icon-sm'}
        weight="fill"
        label={t('common.next')}
        disabled={!playback.music}
        onClick={() => void attempt(call('playback.next'))}
      />
    </div>
  )
}

export function PanicButton({ size = 'icon' }: { size?: 'icon' | 'icon-sm' }) {
  const { t } = useTranslation()
  const panicKey = useStore((s) => s.settings!.hotkeys.panic)
  return (
    <IconButton
      icon={SpeakerSimpleSlashIcon}
      variant="destructive"
      size={size}
      label={t('common.panic')}
      shortcut={panicKey || 'Shift+Esc'}
      onClick={() => void attempt(call('playback.panic'))}
    />
  )
}

export function NowPlayingInfo() {
  const { t } = useTranslation()
  const app = useStore((s) => s.app)!
  const library = useStore((s) => s.library)!
  const { music, activeTabId, paused } = app.playback
  const track = music ? library.tracks.find((x) => x.id === music.trackId) : undefined
  const tab = activeTabId ? library.tabs.find((x) => x.id === activeTabId) : undefined
  const notInVoice = app.voice.status === 'disconnected' && (music !== null || app.playback.ambience.length > 0)
  const ArtIcon = tab ? tabIcon(tab.icon) : MusicNotesIcon

  return (
    <div className="flex min-w-0 items-center gap-3">
      <div
        className={cn(
          'flex size-11 shrink-0 items-center justify-center rounded-xl',
          music ? 'bg-primary/15 text-primary' : 'bg-secondary text-muted-foreground'
        )}
      >
        <ArtIcon className="size-5" weight="fill" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {music && <Equalizer paused={paused} />}
          <span className={cn('truncate text-sm font-medium', !track && 'text-muted-foreground')}>{track?.title ?? t('player.nothing')}</span>
        </div>
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {notInVoice ? (
            <span className="flex items-center gap-1 truncate text-warning">
              <WarningIcon weight="fill" className="size-3.5 shrink-0" />
              {t('player.notInVoiceWarning')}
            </span>
          ) : (
            <>
              {tab && <span className="truncate">{text(tab.name, app.language)}</span>}
              {paused && music && <span className="shrink-0">· {t('player.paused')}</span>}
            </>
          )}
        </div>
        {app.playback.ambience.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {app.playback.ambience.map((id) => (
              <Badge key={id} variant="secondary" className="h-5 max-w-44 gap-1 pr-0.5 font-normal">
                <WavesIcon className="size-3" />
                <span className="truncate">{library.tracks.find((x) => x.id === id)?.title ?? '...'}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="size-4 rounded-full"
                  aria-label={t('common.stop')}
                  onClick={() => void attempt(call('playback.toggleAmbience', { trackId: id }))}
                >
                  <XIcon className="size-2.5" />
                </Button>
              </Badge>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function PlaybackProgress() {
  const music = useStore((s) => s.app!.playback.music)
  const progress = music ? Math.min(100, (music.positionMs / Math.max(1, music.durationMs)) * 100) : 0
  return (
    <div className="flex w-full items-center gap-2 text-[0.6875rem] text-muted-foreground tabular-nums">
      <span className="w-9 text-right">{formatDuration(music?.positionMs ?? 0)}</span>
      <Progress value={progress} className="h-1 flex-1" />
      <span className="w-9">{formatDuration(music?.durationMs ?? 0)}</span>
    </div>
  )
}

/** Shown when the DM makes the player taller: the next songs in the queue, in order. */
function UpNext() {
  const { t } = useTranslation()
  const upNext = useStore((s) => s.app!.playback.upNext)
  const tracks = useStore((s) => s.library!.tracks)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden border-t border-border pt-2" data-testid="up-next">
      <span className="text-[0.6875rem] font-medium text-muted-foreground">{t('player.upNext')}</span>
      {upNext.length === 0 ? (
        <span className="text-xs text-muted-foreground">{t('player.upNextEmpty')}</span>
      ) : (
        <ol className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-1.5">
          {upNext.map((id, i) => {
            const track = tracks.find((x) => x.id === id)
            return (
              <li key={`${id}-${i}`} className="flex h-9 min-w-0 items-center gap-2 rounded-xl bg-secondary px-3 text-xs">
                <span className="w-3 shrink-0 text-muted-foreground tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{track?.title ?? '?'}</span>
                {track && <span className="shrink-0 text-muted-foreground tabular-nums">{formatDuration(track.durationMs)}</span>}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

/** Above this share of the window the player has room for the up-next list. */
const UP_NEXT_FROM = 16

/** Bottom player card: what is playing, transport with progress, then the mixer and panic button. */
export function NowPlaying({ size }: { size: number }) {
  const showMixer = useStore((s) => s.settings!.layout.showMixer)
  return (
    // The height is a share of the window, but never less than its content needs (min-h-fit).
    <footer
      className="mx-3 mb-3 flex min-h-fit shrink-0 flex-col gap-3 rounded-3xl bg-card px-4 py-3 ring-1 ring-foreground/5"
      style={{ height: `${size}%` }}
      data-testid="player"
    >
      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(16rem,26rem)_minmax(0,1fr)] items-center gap-6">
        <NowPlayingInfo />
        <div className="flex flex-col items-center gap-1.5">
          <Transport size="lg" />
          <PlaybackProgress />
        </div>
        <div className="flex items-center justify-end gap-3">
          {showMixer ? (
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
              {BUSES.map((bus) => (
                <BusSlider key={bus} bus={bus} className="w-28" />
              ))}
            </div>
          ) : (
            <>
              <BusSlider bus="master" className="w-32" />
              <MixerPopover />
            </>
          )}
          <PanicButton />
        </div>
      </div>
      {size >= UP_NEXT_FROM && <UpNext />}
    </footer>
  )
}
