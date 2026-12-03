import { spawn, type ChildProcessByStdio } from 'node:child_process'
import type { Readable } from 'node:stream'
import { ffmpegPath } from '../ffmpeg'
import { logger } from '../logger'
import { BYTES_PER_SECOND, CHANNELS, FRAME_BYTES, SAMPLE_RATE } from './constants'
import type { FrameSource } from './mix-core'

/** `startMs` starts a file part-way through (seeking in a song). */
export type SourceInput = { file: string; startMs?: number } | { lavfi: string }

const HIGH_WATER = BYTES_PER_SECOND // pause ffmpeg when 1 s is buffered
const LOW_WATER = BYTES_PER_SECOND / 2 // resume below 0.5 s

const live = new Set<FfmpegSource>()

/** Kills every running decoder; used on shutdown so no ffmpeg process is left behind. */
export function destroyAllSources(): void {
  for (const source of [...live]) source.destroy()
}

export function liveSourceCount(): number {
  return live.size
}

export function buildDecoderArgs(input: SourceInput, loop: boolean): string[] {
  const start = 'file' in input && input.startMs && input.startMs > 0 ? ['-ss', (input.startMs / 1000).toFixed(3)] : []
  // -ss before -i seeks the input itself, so ffmpeg jumps there instead of decoding everything before it.
  const inputArgs = 'file' in input ? [...start, '-i', input.file] : ['-f', 'lavfi', '-i', input.lavfi]
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    ...(loop ? ['-stream_loop', '-1'] : []),
    ...inputArgs,
    '-map',
    '0:a:0',
    '-vn',
    '-f',
    's16le',
    '-ar',
    String(SAMPLE_RATE),
    '-ac',
    String(CHANNELS),
    'pipe:1'
  ]
}

/**
 * Decodes an audio file (or lavfi expression) to 48 kHz stereo PCM with an ffmpeg child process
 * and hands it out in exact 20 ms frames. Applies backpressure so at most about one second is buffered.
 */
export class FfmpegSource implements FrameSource {
  private readonly proc: ChildProcessByStdio<null, Readable, Readable>
  private chunks: Buffer[] = []
  private buffered = 0
  private paused = false
  private ended = false
  private destroyed = false
  private stderrTail = ''
  finished = false

  constructor(input: SourceInput, loop: boolean) {
    this.proc = spawn(ffmpegPath(), buildDecoderArgs(input, loop), {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    live.add(this)
    this.proc.stdout.on('data', (chunk: Buffer) => {
      this.chunks.push(chunk)
      this.buffered += chunk.length
      if (this.buffered > HIGH_WATER && !this.paused) {
        this.proc.stdout.pause()
        this.paused = true
      }
    })
    this.proc.stdout.on('end', () => {
      this.ended = true
    })
    this.proc.stderr.setEncoding('utf8')
    this.proc.stderr.on('data', (text: string) => {
      this.stderrTail = (this.stderrTail + text).slice(-2000)
    })
    this.proc.on('error', (error) => {
      logger.error('ffmpeg decoder failed to start', error)
      this.ended = true
    })
    this.proc.on('close', (code) => {
      this.ended = true
      live.delete(this)
      if (code !== 0 && !this.destroyed) logger.warn(`ffmpeg decoder exited with code ${code}: ${this.stderrTail.trim()}`)
    })
  }

  readFrame(): Buffer | null {
    if (this.destroyed) {
      this.finished = true
      return null
    }
    if (this.buffered < FRAME_BYTES) {
      if (this.ended) {
        this.finished = true
        if (this.buffered > 0) {
          // Pad the last partial frame with silence.
          const tail = Buffer.alloc(FRAME_BYTES)
          Buffer.concat(this.chunks, this.buffered).copy(tail)
          this.chunks = []
          this.buffered = 0
          return tail
        }
      }
      return null
    }
    const out = Buffer.allocUnsafe(FRAME_BYTES)
    let offset = 0
    while (offset < FRAME_BYTES) {
      const head = this.chunks[0]!
      const take = Math.min(head.length, FRAME_BYTES - offset)
      head.copy(out, offset, 0, take)
      offset += take
      if (take === head.length) this.chunks.shift()
      else this.chunks[0] = head.subarray(take)
    }
    this.buffered -= FRAME_BYTES
    if (this.paused && this.buffered < LOW_WATER) {
      this.paused = false
      this.proc.stdout.resume()
    }
    return out
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.finished = true
    this.chunks = []
    this.buffered = 0
    this.proc.stdout.removeAllListeners('data')
    this.proc.stdout.resume()
    if (this.proc.exitCode === null) this.proc.kill()
    live.delete(this)
  }
}
