import { FRAME_BYTES, FRAME_SAMPLES } from '../src/main/audio/constants'
import type { FrameSource } from '../src/main/audio/mix-core'

/** A source that yields `frames` frames of a constant sample value (-1..1), then finishes. */
export class ConstantSource implements FrameSource {
  finished = false
  destroyed = false
  private served = 0

  constructor(
    private readonly value: number,
    private readonly frames = Number.POSITIVE_INFINITY
  ) {}

  readFrame(): Buffer | null {
    if (this.served >= this.frames) {
      this.finished = true
      return null
    }
    this.served++
    const buf = Buffer.alloc(FRAME_BYTES)
    const sample = Math.round(this.value * 32767)
    for (let i = 0; i < FRAME_SAMPLES * 2; i++) buf.writeInt16LE(sample, i * 2)
    return buf
  }

  destroy(): void {
    this.destroyed = true
    this.finished = true
  }
}

export function peak(frame: Buffer): number {
  let max = 0
  for (let i = 0; i < frame.length; i += 2) max = Math.max(max, Math.abs(frame.readInt16LE(i)))
  return max / 32767
}

export function sampleAt(frame: Buffer, index: number): number {
  return frame.readInt16LE(index * 4) / 32767
}

export const FULL_VOLUME = { master: 1, music: 1, ambience: 1, sfx: 1 }
