import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { z } from 'zod'
import { logger } from './logger'

export interface JsonFileOptions<T> {
  /** Upgrades data written by an older app version before it is validated. */
  migrate?: (raw: unknown) => unknown
  /** Recovers the valid parts of a file that failed validation; `dropped` counts what was lost. */
  salvage?: (raw: unknown) => { data: T; dropped: number }
}

/** What went wrong while loading, for a notice in the UI. The original file is always kept at `copy`. */
export interface LoadIssue {
  kind: 'salvaged' | 'unreadable'
  dropped: number
  copy: string | null
}

/**
 * A JSON document on disk validated by a zod schema.
 * Writes are atomic (temp file + rename) and debounced. A file that fails validation is never thrown away:
 * a copy is kept next to it and whatever can still be read is used.
 */
export class JsonFile<S extends z.ZodType> {
  private timer: NodeJS.Timeout | null = null
  private pending: (() => z.output<S>) | null = null
  issue: LoadIssue | null = null

  constructor(
    private readonly path: string,
    private readonly schema: S,
    private readonly fallback: () => z.output<S>,
    private readonly options: JsonFileOptions<z.output<S>> = {}
  ) {}

  load(): z.output<S> {
    this.issue = null
    if (!existsSync(this.path)) return this.fallback()
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(this.path, 'utf8')) as unknown
    } catch (error) {
      // Not JSON at all (e.g. cut off by a power failure): nothing to salvage, so keep it aside and start fresh.
      const copy = this.keepCopy('corrupt', true)
      logger.error(`Could not parse ${this.path}`, error)
      this.issue = { kind: 'unreadable', dropped: 0, copy }
      return this.fallback()
    }
    const migrated = this.options.migrate ? this.options.migrate(raw) : raw
    const parsed = this.schema.safeParse(migrated)
    if (parsed.success) return parsed.data
    logger.error(`${this.path} failed validation`, parsed.error)
    const copy = this.keepCopy('unreadable', false)
    if (this.options.salvage) {
      const salvaged = this.options.salvage(migrated)
      logger.warn(`Salvaged ${this.path}; dropped ${salvaged.dropped} entries`)
      this.issue = { kind: 'salvaged', dropped: salvaged.dropped, copy }
      return salvaged.data
    }
    this.issue = { kind: 'unreadable', dropped: 0, copy }
    return this.fallback()
  }

  /** Keeps the file as it was before this version touched it. Copies (not moves) unless the file is useless. */
  private keepCopy(label: string, move: boolean): string | null {
    const copy = `${this.path}.${label}-${Date.now()}`
    try {
      if (move) renameSync(this.path, copy)
      else copyFileSync(this.path, copy)
      return copy
    } catch (error) {
      logger.error(`Could not keep a copy of ${this.path}`, error)
      return null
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
