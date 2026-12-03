import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import {
  LightningIcon,
  MusicNotesIcon,
  PauseIcon,
  PlayIcon,
  QueueIcon,
  RepeatIcon,
  RepeatOnceIcon,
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
import { BUSES, type Bus, type RepeatMode } from '@shared/types'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@renderer/components/ui/popover'
import { Slider } from '@renderer/components/ui/slider'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { call } from '../lib/api'
import { formatDuration, text } from '../lib/format'
import { tabIcon } from '../lib/icons'
import { attempt, useAudible, useStore } from '../lib/store'
import { Equalizer, IconButton, Marquee } from './common'
import { QueueButton } from './QueuePanel'

const BUS_ICONS: Record<Bus, Icon> = {
  master: SpeakerHighIcon,
  music: MusicNotesIcon,
  ambience: WavesIcon,
  sfx: LightningIcon
}

function setVolume(bus: Bus, value: number): void {
  void attempt(call('playback.setVolume', { bus, value }))
}

/**
 * One bus fader: icon with the bus name as tooltip, then a thin Apple-style slider. The mouse wheel turns it
 * anywhere over the row, and a little above and below it (an invisible zone), not only on the thin line.
 */
export function BusSlider({ bus, className }: { bus: Bus; className?: string }) {
  const { t } = useTranslation()
  const value = useStore((s) => s.app!.playback.volumes[bus])
  const BusIcon = BUS_ICONS[bus]
  return (
    <div data-wheel-zone className={cn('relative flex items-center gap-2 before:absolute before:inset-x-0 before:-inset-y-[3px]', className)}>
      <Tooltip>
        <TooltipTrigger asChild>
          <BusIcon className="size-4 shrink-0 text-muted-foreground" />
        </TooltipTrigger>
        <TooltipContent>
          {t(`player.${bus}`)} {Math.round(value * 100)}%
        </TooltipContent>
      </Tooltip>
      <Slider
        wheel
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

/** The repeat button steps through off, the whole playlist, this song, like Spotify's. */
const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: 'all', all: 'one', one: 'off' }

export function Transport({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const { t } = useTranslation()
  const playback = useStore((s) => s.app!.playback)
  const pauseKey = useStore((s) => s.settings!.hotkeys.pause)
  const voiceStatus = useStore((s) => s.app!.voice.status)
  const big = size === 'lg'
  // With nothing playing there is nothing to pause: show a disabled Play instead of an active-looking Pause.
  const idle = !playback.music && playback.ambience.length === 0
  // Not in a voice channel: nothing can be heard, so the button shows Play, and pressing it brings the bot in.
  const waiting = !idle && voiceStatus !== 'connected'
  const joining = voiceStatus === 'connecting' || voiceStatus === 'reconnecting'
  const press = async (): Promise<void> => {
    if (!waiting) {
      await attempt(call(playback.paused ? 'playback.resume' : 'playback.pause'))
      return
    }
    if (playback.paused) await attempt(call('playback.resume'))
    await attempt(call('voice.joinMine'))
  }
  return (
    <div className="flex items-center gap-1.5">
      {/* As wide as the repeat button on the other side, so Play stays centred over the song line. */}
      <span aria-hidden className={big ? 'size-9' : 'size-8'} />
      <IconButton
        icon={StopIcon}
        size={big ? 'icon' : 'icon-sm'}
        weight="fill"
        label={t('common.stop')}
        disabled={!playback.music}
        onClick={() => void attempt(call('playback.stop'))}
      />
      <IconButton
        icon={playback.paused || idle || waiting ? PlayIcon : PauseIcon}
        variant="default"
        weight="fill"
        size={big ? 'icon-lg' : 'icon'}
        disabled={idle || joining}
        data-testid="play-pause"
        label={waiting ? t('player.joinAndPlay') : playback.paused ? t('common.resume') : t('common.pause')}
        shortcut={waiting ? undefined : pauseKey}
        onClick={() => void press()}
      />
      <IconButton
        icon={SkipForwardIcon}
        size={big ? 'icon' : 'icon-sm'}
        weight="fill"
        label={t('common.next')}
        disabled={!playback.music}
        onClick={() => void attempt(call('playback.next'))}
      />
      <IconButton
        icon={playback.repeat === 'one' ? RepeatOnceIcon : RepeatIcon}
        size={big ? 'icon' : 'icon-sm'}
        weight={playback.repeat === 'off' ? undefined : 'fill'}
        label={t(`player.repeat.${playback.repeat}`)}
        active={playback.repeat !== 'off'}
        data-testid="repeat"
        className={cn(playback.repeat !== 'off' && 'text-primary')}
        onClick={() => void attempt(call('playback.setRepeat', { mode: NEXT_REPEAT[playback.repeat] }))}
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
  const { ambience, sfx, sfxRepeating, queued } = app.playback
  const notInVoice = app.voice.status === 'disconnected' && (music !== null || ambience.length + sfx.length + sfxRepeating.length > 0)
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
            <span className="flex min-w-0 items-center gap-1 text-warning" data-testid="not-in-voice">
              <WarningIcon weight="fill" className="size-3.5 shrink-0" />
              <Marquee title={t('player.notInVoiceWarning')}>{t('player.notInVoiceWarning')}</Marquee>
            </span>
          ) : (
            <>
              {tab && <span className="truncate">{text(tab.name)}</span>}
              {paused && music && <span className="shrink-0">· {t('player.paused')}</span>}
              {queued.length > 0 && (
                <span className="flex shrink-0 items-center gap-1">
                  {(tab || (paused && music)) && '·'}
                  <QueueIcon className="size-3.5" />
                  {t('player.queuedCount', { count: queued.length })}
                </span>
              )}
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

/** Wave shape of the played part of the progress line, in pixels. */
const WAVE_LENGTH = 18
const WAVE_AMPLITUDE = 2.5
const WAVE_HEIGHT = 16
/** Arrow keys move this far; Page Up / Page Down six times as far. */
const KEY_STEP_MS = 5000

/** Width of an element in pixels, kept current as it resizes. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry?.contentRect.width ?? 0)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

/** A sine wave one wavelength wider than the line on each side, so sliding it by a wavelength loops seamlessly. */
function wavePath(width: number): string {
  const mid = WAVE_HEIGHT / 2
  const points: string[] = []
  for (let x = -WAVE_LENGTH; x <= width + WAVE_LENGTH; x += 2) {
    points.push(`${x},${(mid + WAVE_AMPLITUDE * Math.sin((2 * Math.PI * x) / WAVE_LENGTH)).toFixed(2)}`)
  }
  return `M${points.join('L')}`
}

/**
 * Song position as a line: the played part ripples while the music plays and lies flat when paused; the rest is
 * a plain line. Click or drag anywhere on it to jump in the song (arrow keys move 5 seconds).
 */
/**
 * The handle on the song line: the icon of the scene that is playing (or its playlist, or a note), rocking gently
 * from side to side while the music plays and standing still when paused.
 */
function SeekThumb({ x, dragging, rocking }: { x: number; dragging: boolean; rocking: boolean }) {
  const sceneIcon = useStore((s) =>
    s.app!.playback.activeSceneId ? s.library!.scenes.find((x) => x.id === s.app!.playback.activeSceneId)?.icon : undefined
  )
  const tabIconName = useStore((s) =>
    s.app!.playback.activeTabId ? s.library!.tabs.find((x) => x.id === s.app!.playback.activeTabId)?.icon : undefined
  )
  const name = sceneIcon ?? tabIconName
  const ThumbIcon = name ? tabIcon(name) : MusicNotesIcon
  return (
    <div
      aria-hidden
      data-testid="seek-thumb"
      className={cn(
        'pointer-events-none absolute top-1/2 transition-transform duration-150',
        dragging ? 'scale-115' : 'group-hover/seek:scale-110 group-focus-visible/seek:scale-110'
      )}
      style={{ left: x, translate: '-50% -50%' }}
    >
      <span
        className={cn(
          'flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md ring-2 ring-card',
          rocking && 'seek-thumb-rock'
        )}
      >
        <ThumbIcon weight="fill" className="size-3.5" />
      </span>
    </div>
  )
}

export function PlaybackProgress() {
  const { t } = useTranslation()
  const music = useStore((s) => s.app!.playback.music)
  const paused = useStore((s) => s.app!.playback.paused)
  const audible = useAudible()
  const [ref, width] = useWidth<HTMLDivElement>()
  const clipId = `seek-${useId().replace(/[^\w-]/g, '')}`
  /** Where the pointer is while dragging (a ref for the handlers, state for drawing). */
  const dragRef = useRef<number | null>(null)
  const [dragMs, setDragMsState] = useState<number | null>(null)
  const setDragMs = (ms: number | null): void => {
    dragRef.current = ms
    setDragMsState(ms)
  }
  /** Where a seek was sent, shown until the app reports the new position (so the line does not jump back). */
  const [pendingMs, setPendingMs] = useState<number | null>(null)

  const durationMs = music?.durationMs ?? 0
  const liveMs = music?.positionMs ?? 0
  const canSeek = music !== null && durationMs > 0

  useEffect(() => {
    if (pendingMs === null) return
    if (Math.abs(liveMs - pendingMs) < 1500) {
      setPendingMs(null)
      return
    }
    const timer = setTimeout(() => setPendingMs(null), 2000)
    return () => clearTimeout(timer)
  }, [liveMs, pendingMs])
  // A new song (or none) cancels whatever was being dragged.
  useEffect(() => {
    setDragMs(null)
    setPendingMs(null)
  }, [music?.trackId])

  const shownMs = dragMs ?? pendingMs ?? liveMs
  const ratio = durationMs > 0 ? Math.min(1, Math.max(0, shownMs / durationMs)) : 0
  const x = ratio * width
  const path = useMemo(() => wavePath(width), [width])
  const rippling = music !== null && !paused && audible

  const msAt = (clientX: number): number => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return 0
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * durationMs
  }
  const seek = (ms: number): void => {
    const target = Math.min(Math.max(0, ms), durationMs)
    setPendingMs(target)
    void attempt(call('playback.seek', { positionMs: target }))
  }
  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (!canSeek || e.button !== 0) return
    try {
      // Keeps the drag going when the pointer leaves the bar.
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // A pointer the browser no longer tracks: the click still seeks.
    }
    setDragMs(msAt(e.clientX))
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (dragRef.current !== null) setDragMs(msAt(e.clientX))
  }
  const onPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    if (dragRef.current === null) return
    seek(msAt(e.clientX))
    setDragMs(null)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (!canSeek) return
    const step = {
      ArrowLeft: -KEY_STEP_MS,
      ArrowDown: -KEY_STEP_MS,
      ArrowRight: KEY_STEP_MS,
      ArrowUp: KEY_STEP_MS,
      PageDown: -6 * KEY_STEP_MS,
      PageUp: 6 * KEY_STEP_MS
    }[e.key]
    if (step === undefined && e.key !== 'Home') return
    e.preventDefault()
    seek(e.key === 'Home' ? 0 : shownMs + (step ?? 0))
  }

  return (
    // Room on each side for the round handle, so it never covers the times.
    <div className="flex w-full items-center gap-3.5 text-[0.6875rem] text-muted-foreground tabular-nums">
      <span className={cn('w-9 text-right', dragMs !== null && 'text-foreground')}>{formatDuration(shownMs)}</span>
      <div
        ref={ref}
        role="slider"
        tabIndex={canSeek ? 0 : -1}
        aria-label={t('player.seek')}
        aria-disabled={!canSeek}
        aria-valuemin={0}
        aria-valuemax={Math.round(durationMs / 1000)}
        aria-valuenow={Math.round(shownMs / 1000)}
        aria-valuetext={`${formatDuration(shownMs)} / ${formatDuration(durationMs)}`}
        data-testid="seek-bar"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDragMs(null)}
        onKeyDown={onKeyDown}
        className={cn(
          'group/seek relative h-4 flex-1 touch-none rounded-full outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50',
          canSeek ? 'cursor-pointer' : 'cursor-default'
        )}
      >
        {width > 0 && (
          <svg width={width} height={WAVE_HEIGHT} className="absolute inset-0 overflow-visible" aria-hidden>
            <defs>
              <clipPath id={clipId}>
                <rect x={0} y={-4} width={x} height={WAVE_HEIGHT + 8} />
              </clipPath>
            </defs>
            {/* The part still to play. */}
            <line
              x1={Math.min(width, x + 4)}
              x2={width}
              y1={WAVE_HEIGHT / 2}
              y2={WAVE_HEIGHT / 2}
              className="stroke-foreground/15"
              strokeWidth={3}
              strokeLinecap="round"
            />
            {/*
              The played part: flattens when paused, slides one wavelength per cycle while playing. The stroke does
              not scale with the wave (vector-effect), so a flattened wave is still a 3 px line; a scale of exactly 0
              would hide it, and so would a flat stroke that scales with it.
            */}
            <g clipPath={`url(#${clipId})`}>
              <g className="seek-wave-amp" style={{ transform: `scaleY(${rippling ? 1 : 0.001})` }}>
                <path
                  d={path}
                  vectorEffect="non-scaling-stroke"
                  className={cn('seek-wave fill-none stroke-primary', !rippling && 'paused')}
                  style={{ ['--wave-len' as string]: `${WAVE_LENGTH}px` }}
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            </g>
          </svg>
        )}
        {canSeek && width > 0 && <SeekThumb x={x} dragging={dragMs !== null} rocking={rippling && dragMs === null} />}
      </div>
      <span className="w-9">{formatDuration(durationMs)}</span>
    </div>
  )
}

/** Shown when the DM makes the player taller: the next songs in the queue, in order. */
function UpNext() {
  const { t } = useTranslation()
  const upNext = useStore((s) => s.app!.playback.upNext)
  const queuedCount = useStore((s) => s.app!.playback.queued.length)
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
            // Songs added with "Add to queue" come first; they can be taken out again.
            const queued = i < queuedCount
            return (
              <li
                key={`${id}-${i}`}
                className={cn(
                  'flex h-9 min-w-0 items-center gap-2 rounded-xl bg-secondary px-3 text-xs',
                  queued && 'bg-primary/10 ring-1 ring-primary/25'
                )}
              >
                {/* Same width with or without the icon, so the titles line up. */}
                <span className="flex size-3.5 shrink-0">
                  {queued && <QueueIcon className="size-3.5 text-primary" aria-label={t('queue.queued')} />}
                </span>
                <span className="min-w-0 flex-1 truncate">{track?.title ?? '?'}</span>
                {track && <span className="shrink-0 text-muted-foreground tabular-nums">{formatDuration(track.durationMs)}</span>}
                {queued && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="-mr-1.5 size-6 rounded-full"
                    aria-label={t('queue.remove')}
                    onClick={() => void attempt(call('playback.removeFromQueue', { index: i }))}
                  >
                    <XIcon className="size-3" />
                  </Button>
                )}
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
          <QueueButton />
          <PanicButton />
        </div>
      </div>
      {size >= UP_NEXT_FROM && <UpNext />}
    </footer>
  )
}
