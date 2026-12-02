import { spawn } from 'node:child_process'
import ffmpegStatic from 'ffmpeg-static'
import { AppError } from './errors'

let resolvedPath: string | null = null

/** Absolute path to the bundled ffmpeg binary (unpacked from the asar archive in production). */
export function ffmpegPath(): string {
  if (resolvedPath) return resolvedPath
  if (!ffmpegStatic) throw new AppError('ffmpeg.missing')
  resolvedPath = ffmpegStatic.replace('app.asar', 'app.asar.unpacked')
  return resolvedPath
}

export interface RunResult {
  code: number | null
  stderr: string
}

/** Runs ffmpeg to completion and returns its stderr (where ffmpeg prints media info and filter reports). */
export function runFfmpeg(args: string[], timeoutMs = 120_000): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath(), args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (chunk: string) => {
      stderr += chunk
      if (stderr.length > 1_000_000) stderr = stderr.slice(-200_000)
    })
    const timer = setTimeout(() => {
      proc.kill()
      reject(new AppError('ffmpeg.timeout'))
    }, timeoutMs)
    proc.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    proc.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stderr })
    })
  })
}

export interface AudioMeta {
  title?: string
  artist?: string
  album?: string
  genre?: string
}

export interface ProbeResult {
  durationMs: number
  hasAudio: boolean
  meta: AudioMeta
}

const META_KEYS = ['title', 'artist', 'album', 'genre'] as const

/** Parses duration, audio stream presence and the common tags (ID3 / Vorbis comments) from `ffmpeg -i` output. */
export function parseProbe(stderr: string): ProbeResult {
  const duration = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(stderr)
  let durationMs = 0
  if (duration) {
    const [, h, m, s] = duration
    durationMs = Math.round((Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000)
  }
  const hasAudio = /Stream #\d+:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Audio:/.test(stderr)
  const meta: AudioMeta = {}
  for (const key of META_KEYS) {
    // Metadata lines look like "    title           : Galway" (Vorbis tags may be upper case).
    const match = new RegExp(`^\\s+${key}\\s*:\\s(.+)$`, 'im').exec(stderr)
    const value = match?.[1]?.trim()
    if (value) meta[key] = value.slice(0, 200)
  }
  return { durationMs, hasAudio, meta }
}

export async function probe(file: string): Promise<ProbeResult> {
  // Without an output file ffmpeg exits with code 1 after printing the input info, which is expected.
  const { stderr } = await runFfmpeg(['-hide_banner', '-i', file], 30_000)
  return parseProbe(stderr)
}

/** Parses the integrated loudness (LUFS) from the ebur128 filter summary. */
export function parseIntegratedLoudness(stderr: string): number | null {
  const summary = stderr.lastIndexOf('Integrated loudness:')
  if (summary === -1) return null
  const match = /I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/.exec(stderr.slice(summary))
  if (!match) return null
  const value = Number(match[1])
  return Number.isFinite(value) && value > -70 ? value : null
}

/** Measures integrated loudness of up to the first 5 minutes of a file. */
export async function measureLoudness(file: string): Promise<number | null> {
  const { stderr } = await runFfmpeg(
    ['-hide_banner', '-nostats', '-t', '300', '-i', file, '-map', '0:a:0', '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'],
    180_000
  )
  return parseIntegratedLoudness(stderr)
}

export const TARGET_LUFS = -18

/** Gain in dB that brings a file to the target loudness, limited so quiet or broken files are not blasted. */
export function normalizationGain(lufs: number | null): number {
  if (lufs === null) return 0
  return Math.max(-12, Math.min(12, Math.round((TARGET_LUFS - lufs) * 10) / 10))
}
