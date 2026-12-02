import { Readable } from 'node:stream'
import OpusScript from 'opusscript'
import { CHANNELS, FRAME_SAMPLES, OPUS_BITRATE, OPUS_SET_BITRATE_REQUEST, SAMPLE_RATE } from './constants'
import type { MixCore } from './mix-core'

/**
 * Pull-based Opus stream for @discordjs/voice (StreamType.Opus).
 * Each read mixes exactly one 20 ms frame and encodes it, and the tiny high-water mark keeps
 * only two packets queued, so a new SFX is heard about 40 ms after it is triggered (plus network).
 */
export class OpusMixerStream extends Readable {
  private readonly encoder: OpusScript

  constructor(private readonly core: MixCore) {
    super({ objectMode: true, highWaterMark: 2 })
    this.encoder = new OpusScript(SAMPLE_RATE, CHANNELS, OpusScript.Application.AUDIO)
    this.encoder.encoderCTL(OPUS_SET_BITRATE_REQUEST, OPUS_BITRATE)
  }

  override _read(): void {
    const pcm = this.core.mixFrame()
    this.push(this.encoder.encode(pcm, FRAME_SAMPLES))
  }

  override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
    this.encoder.delete()
    callback(error)
  }
}
