export const SAMPLE_RATE = 48_000
export const CHANNELS = 2
export const FRAME_MS = 20
/** Samples per channel in one 20 ms frame. */
export const FRAME_SAMPLES = (SAMPLE_RATE * FRAME_MS) / 1000
/** Bytes in one 20 ms frame of signed 16-bit interleaved stereo PCM. */
export const FRAME_BYTES = FRAME_SAMPLES * CHANNELS * 2
export const BYTES_PER_SECOND = SAMPLE_RATE * CHANNELS * 2
export const OPUS_BITRATE = 96_000
export const OPUS_SET_BITRATE_REQUEST = 4002

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20)
}
