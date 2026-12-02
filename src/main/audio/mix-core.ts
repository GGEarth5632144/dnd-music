import type { Bus } from '@shared/types'
import { CHANNELS, FRAME_BYTES, FRAME_MS, FRAME_SAMPLES, SAMPLE_RATE } from './constants'

/** Anything that yields 20 ms frames of s16le stereo PCM. */
export interface FrameSource {
  /** Returns exactly FRAME_BYTES, or null when no data is ready yet (or ever again, see `finished`). */
  readFrame(): Buffer | null
  /** True once the source will never produce another frame. */
  readonly finished: boolean
  destroy(): void
}

export type LayerBus = Exclude<Bus, 'master'>
export type LayerEndReason = 'finished' | 'stopped'

const HALF_PI = Math.PI / 2
const LIMIT = 0.98
const LIMITER_RELEASE_PER_FRAME = 0.02
/** Fastest bus volume change per frame, so slider moves never click. */
const MAX_BUS_DELTA_PER_FRAME = 0.25

/**
 * One playing sound. `progress` runs 0..1 linearly during fades and the audible amplitude is
 * sin(progress * pi/2), which makes a simultaneous fade-in/fade-out an equal-power crossfade.
 */
export class Layer {
  private progress: number
  private target = 1
  private step = 0
  framesPlayed = 0
  stopping = false
  /** Paused: fades to silence, then stops reading its source so it resumes from the same spot. */
  held = false
  done = false

  constructor(
    readonly id: string,
    readonly bus: LayerBus,
    readonly source: FrameSource,
    /** Static linear gain (loudness normalization x per-track volume). */
    readonly gain: number,
    fadeInMs: number
  ) {
    this.progress = fadeInMs > 0 ? 0 : 1
    if (fadeInMs > 0) this.fadeTo(1, fadeInMs)
  }

  get positionMs(): number {
    return this.framesPlayed * FRAME_MS
  }

  get level(): number {
    return this.progress
  }

  fadeTo(target: number, ms: number): void {
    this.target = Math.max(0, Math.min(1, target))
    const samples = Math.round((ms / 1000) * SAMPLE_RATE)
    if (samples <= 0) {
      this.progress = this.target
      this.step = 0
      return
    }
    this.step = Math.abs(this.target - this.progress) / samples
  }

  stop(fadeMs: number): void {
    this.stopping = true
    this.fadeTo(0, fadeMs)
  }

  /** Fades out and freezes in place (pause). */
  hold(fadeMs: number): void {
    if (this.stopping) return
    this.held = true
    this.fadeTo(0, fadeMs)
  }

  /** Fades back in from where it was held (resume). */
  release(fadeMs: number): void {
    if (this.stopping || !this.held) return
    this.held = false
    this.fadeTo(1, fadeMs)
  }

  /** Held and already silent: the mixer neither reads it nor advances it. */
  get frozen(): boolean {
    return this.held && this.progress <= 0
  }

  /** Advances the fade by one sample and returns the amplitude to apply to that sample. */
  nextAmplitude(): number {
    if (this.progress !== this.target) {
      if (this.progress < this.target) this.progress = Math.min(this.target, this.progress + this.step)
      else this.progress = Math.max(this.target, this.progress - this.step)
    }
    return Math.sin(this.progress * HALF_PI)
  }

  /** Advances the fade by a whole frame without producing audio (used while the source is starved). */
  skipFrame(): void {
    for (let i = 0; i < FRAME_SAMPLES; i++) this.nextAmplitude()
  }
}

/** Ducking dips fast (about 80 ms) and recovers slowly (about half a second), so it never pumps. */
const DUCK_ATTACK_PER_FRAME = 0.25
const DUCK_RELEASE_PER_FRAME = 0.03

class SmoothedGain {
  constructor(
    public value: number,
    public target: number = value,
    private readonly downRate = MAX_BUS_DELTA_PER_FRAME,
    private readonly upRate = MAX_BUS_DELTA_PER_FRAME
  ) {}

  /** Fills `out` with a per-sample ramp from the current value toward the target. */
  fill(out: Float32Array): void {
    const start = this.value
    const delta = Math.max(-this.downRate, Math.min(this.upRate, this.target - start))
    const end = start + delta
    if (delta === 0) {
      out.fill(start)
    } else {
      for (let i = 0; i < out.length; i++) out[i] = start + (delta * (i + 1)) / out.length
    }
    this.value = end
  }
}

export interface MixCoreEvents {
  onLayerEnded?: (layer: Layer, reason: LayerEndReason) => void
  onFrame?: () => void
}

/**
 * Mixes any number of layers into one 20 ms s16le stereo frame with per-bus and master gain,
 * a peak limiter and hard clamp. Pure and synchronous, so it is unit-testable without ffmpeg or Discord.
 */
export class MixCore {
  private layers: Layer[] = []
  private readonly acc = new Float32Array(FRAME_SAMPLES * CHANNELS)
  private readonly busRamps: Record<Bus, Float32Array> = {
    master: new Float32Array(FRAME_SAMPLES),
    music: new Float32Array(FRAME_SAMPLES),
    ambience: new Float32Array(FRAME_SAMPLES),
    sfx: new Float32Array(FRAME_SAMPLES)
  }
  private readonly buses: Record<Bus, SmoothedGain>
  private readonly duck = new SmoothedGain(1, 1, DUCK_ATTACK_PER_FRAME, DUCK_RELEASE_PER_FRAME)
  private readonly duckRamp = new Float32Array(FRAME_SAMPLES)
  private duckGain = 1
  private limiterGain = 1

  constructor(
    volumes: Record<Bus, number>,
    private readonly events: MixCoreEvents = {}
  ) {
    this.buses = {
      master: new SmoothedGain(volumes.master),
      music: new SmoothedGain(volumes.music),
      ambience: new SmoothedGain(volumes.ambience),
      sfx: new SmoothedGain(volumes.sfx)
    }
  }

  add(layer: Layer): void {
    this.layers.push(layer)
  }

  get layerCount(): number {
    return this.layers.length
  }

  /** Layers that can still make a sound (frozen paused layers do not count). */
  get audibleCount(): number {
    let n = 0
    for (const layer of this.layers) if (!layer.frozen) n++
    return n
  }

  allLayers(): readonly Layer[] {
    return this.layers
  }

  setVolume(bus: Bus, value: number): void {
    this.buses[bus].target = Math.max(0, Math.min(1, value))
  }

  /** Lowers music and ambience by `db` (negative) while any sound effect is playing; 0 turns ducking off. */
  setDuck(db: number): void {
    this.duckGain = Math.min(1, 10 ** (Math.min(0, db) / 20))
  }

  /** Removes and destroys layers immediately (no fade, no end event). */
  removeWhere(predicate: (layer: Layer) => boolean): void {
    const keep: Layer[] = []
    for (const layer of this.layers) {
      if (predicate(layer)) {
        layer.done = true
        layer.source.destroy()
      } else keep.push(layer)
    }
    this.layers = keep
  }

  mixFrame(): Buffer {
    const acc = this.acc
    acc.fill(0)
    for (const bus of Object.keys(this.buses) as Bus[]) this.buses[bus].fill(this.busRamps[bus])
    const master = this.busRamps.master
    const sfxActive = this.layers.some((l) => l.bus === 'sfx' && !l.stopping && !l.held && !l.source.finished)
    this.duck.target = sfxActive ? this.duckGain : 1
    this.duck.fill(this.duckRamp)
    if (this.duck.value !== 1 || this.duckRamp[0] !== 1) {
      for (let i = 0; i < FRAME_SAMPLES; i++) {
        this.busRamps.music[i] = this.busRamps.music[i]! * this.duckRamp[i]!
        this.busRamps.ambience[i] = this.busRamps.ambience[i]! * this.duckRamp[i]!
      }
    }

    const ended: [Layer, LayerEndReason][] = []
    for (const layer of this.layers) {
      if (layer.frozen) {
        // Paused: keep the source where it is. A paused layer that is stopped (e.g. Stop while paused) ends now.
        if (layer.stopping) ended.push([layer, 'stopped'])
        continue
      }
      const frame = layer.source.readFrame()
      if (frame) {
        const busRamp = this.busRamps[layer.bus]
        for (let i = 0; i < FRAME_SAMPLES; i++) {
          const amp = layer.nextAmplitude() * layer.gain * busRamp[i]! * master[i]!
          if (amp !== 0) {
            acc[i * 2] = acc[i * 2]! + (frame.readInt16LE(i * 4) / 32768) * amp
            acc[i * 2 + 1] = acc[i * 2 + 1]! + (frame.readInt16LE(i * 4 + 2) / 32768) * amp
          }
        }
        layer.framesPlayed++
      } else {
        layer.skipFrame()
      }
      if (layer.stopping && layer.level <= 0) ended.push([layer, 'stopped'])
      else if (layer.source.finished && !frame) ended.push([layer, 'finished'])
    }

    if (ended.length > 0) {
      const gone = new Set(ended.map(([layer]) => layer))
      this.layers = this.layers.filter((l) => !gone.has(l))
      for (const [layer, reason] of ended) {
        layer.done = true
        layer.source.destroy()
        this.events.onLayerEnded?.(layer, reason)
      }
    }

    const out = this.finish(acc)
    this.events.onFrame?.()
    return out
  }

  private finish(acc: Float32Array): Buffer {
    let peak = 0
    for (let i = 0; i < acc.length; i++) {
      const v = Math.abs(acc[i]!)
      if (v > peak) peak = v
    }
    const desired = peak > LIMIT ? LIMIT / peak : 1
    const start = this.limiterGain
    const end = desired < start ? desired : Math.min(desired, start + (1 - start) * LIMITER_RELEASE_PER_FRAME + 0.0005)
    this.limiterGain = end

    const out = Buffer.allocUnsafe(FRAME_BYTES)
    const samples = acc.length
    for (let i = 0; i < samples; i++) {
      const g = start + ((end - start) * (i + 1)) / samples
      // Attack is instant (g follows `end` when it drops) so peaks never clip; release is gradual.
      const gain = end < start ? end : g
      const v = Math.max(-1, Math.min(1, acc[i]! * gain))
      out.writeInt16LE(Math.round(v * 32767), i * 2)
    }
    return out
  }
}
