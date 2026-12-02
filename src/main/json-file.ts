import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { z } from 'zod'
import { logger } from './logger'

/**
 * A JSON document on disk validated by a zod schema.
 * Writes are atomic (temp file + rename) and debounced; a corrupt file is moved aside instead of crashing the app.
 */
export class JsonFile<S extends z.ZodType> {
  private timer: NodeJS.Timeout | null = null
  private pending: (() => z.output<S>) | null = null

  constructor(
    private readonly path: string,
    private readonly schema: S,
    private readonly fallback: () => z.output<S>
  ) {}

  load(): z.output<S> {
    if (!existsSync(this.path)) return this.fallback()
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8')) as unknown
      return this.schema.parse(raw)
    } catch (error) {
      const backup = `${this.path}.corrupt-${Date.now()}`
      logger.error(`Could not read ${this.path}; moving it to ${backup}`, error)
      try {
        renameSync(this.path, backup)
      } catch (renameError) {
        logger.error('Could not move corrupt file aside', renameError)
      }
      return this.fallback()
    }
  }

  /** Writes immediately. */
  save(data: z.output<S>): void {
    this.cancelPending()
    mkdirSync(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
    renameWithRetry(tmp, this.path)
  }

  /** Writes after a short quiet period, collapsing bursts of changes into one write. */
  scheduleSave(getData: () => z.output<S>, delayMs = 300): void {
    this.pending = getData
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), delayMs)
  }

  flush(): void {
    const getData = this.pending
    this.cancelPending()
    if (getData) this.save(getData())
  }

  private cancelPending(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.pending = null
  }
}

/** Antivirus scanners on Windows can briefly lock files, so retry a few times. */
function renameWithRetry(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= 4 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw error
      // Short synchronous back-off without burning CPU; worst case is about half a second in total.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * (attempt + 1))
    }
  }
}
