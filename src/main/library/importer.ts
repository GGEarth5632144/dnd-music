import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, readdir, stat } from 'node:fs/promises'
import { basename, extname, join, relative } from 'node:path'
import {
  MAX_IMPORT_BYTES,
  SUPPORTED_EXTENSIONS,
  type ImportProgress,
  type ImportResult,
  type Language,
  type ReviewedImportItem,
  type ScanItem,
  type ScanResult,
  type SfxCategory,
  type TabTarget,
  type TrackKind
} from '@shared/types'
import { AppError, isAppError } from '../errors'
import { measureLoudness, normalizationGain, probe } from '../ffmpeg'
import { logger } from '../logger'
import type { AppPaths } from '../paths'
import { suggest, titleFor } from './autotag'
import type { LibraryService } from './service'

export interface ImportRequest {
  paths: string[]
  kind: TrackKind
  tabId: string | null
  sfxCategory?: SfxCategory
}

interface Candidate {
  path: string
  /** Tab to put the file into (folder imports create one tab per selected folder). */
  tabId: string | null
  /** True when the user picked the file directly, so unsupported formats are reported instead of skipped. */
  explicit: boolean
}

const MAX_FOLDER_DEPTH = 5
/** ffmpeg runs in separate processes, so a few files at once uses the CPU well without starving the mixer. */
const SCAN_CONCURRENCY = 4
const IMPORT_CONCURRENCY = 3

/** Runs `worker` over items with limited concurrency; stops picking new items once `shouldStop` returns true. */
export async function runPool<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
  shouldStop: () => boolean = () => false
): Promise<void> {
  let next = 0
  const lanes = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length && !shouldStop()) {
      const index = next++
      await worker(items[index]!, index)
    }
  })
  await Promise.all(lanes)
}

export interface ScanContext {
  language: Language
  /** Where loose files go when nothing else matches (the tab that was open when they were dropped). */
  fallback: TabTarget
}

export function isSupportedAudio(path: string): boolean {
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(extname(path).toLowerCase())
}

export function titleFromFileName(path: string): string {
  const name = basename(path, extname(path)).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim()
  return (name || 'Untitled').slice(0, 200)
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

async function collectFolder(dir: string, depth: number, out: string[]): Promise<void> {
  if (depth > MAX_FOLDER_DEPTH) return
  const entries = await readdir(dir, { withFileTypes: true })
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) await collectFolder(full, depth + 1, out)
    else if (entry.isFile() && isSupportedAudio(full)) out.push(full)
  }
}

/**
 * Imports audio files into the library: validates, de-duplicates by content hash, measures loudness,
 * copies the file into the app library folder and links it to a tab or creates an SFX pad.
 */
export class Importer {
  private running = false

  constructor(
    private readonly library: LibraryService,
    private readonly paths: AppPaths
  ) {}

  private cancelled = false

  get busy(): boolean {
    return this.running
  }

  cancel(): void {
    this.cancelled = true
  }

  /**
   * Reads picked files and folders for the review popup: validates each file, hashes it (to spot duplicates),
   * reads length and embedded tags, and suggests tab, kind and tags. Nothing is copied yet.
   */
  async scan(paths: string[], context: ScanContext, onProgress: (p: ImportProgress) => void): Promise<ScanResult> {
    if (this.running) throw new AppError('import.busy')
    this.running = true
    try {
      const entries: { path: string; relPath: string; rootName: string | null }[] = []
      const roots: string[] = []
      for (const path of paths) {
        let info
        try {
          info = await stat(path)
        } catch {
          continue
        }
        if (info.isDirectory()) {
          const files: string[] = []
          await collectFolder(path, 0, files)
          roots.push(basename(path))
          for (const file of files) entries.push({ path: file, relPath: relative(path, file), rootName: basename(path) })
        } else {
          entries.push({ path, relPath: basename(path), rootName: null })
        }
      }

      const tabs = this.library.view().tabs.map((t) => ({ id: t.id, name: t.name }))
      const items: ScanItem[] = new Array<ScanItem>(entries.length)
      let done = 0
      onProgress({ phase: 'scan', done, total: entries.length, current: '' })
      await runPool(entries, SCAN_CONCURRENCY, async (entry, index) => {
        const item: ScanItem = {
          path: entry.path,
          relPath: entry.relPath,
          fileName: basename(entry.path),
          sizeBytes: 0,
          durationMs: 0,
          hash: '',
          duplicateOf: null,
          errorCode: null,
          suggestion: { title: titleFor(entry.relPath, {}), kind: 'music', tab: { type: 'none' }, tags: [], sfxCategory: 'other', reason: '' }
        }
        try {
          if (!isSupportedAudio(entry.path)) {
            item.errorCode = 'library.unsupportedFormat'
          } else {
            const info = await stat(entry.path)
            item.sizeBytes = info.size
            if (info.size > MAX_IMPORT_BYTES) item.errorCode = 'library.tooLarge'
            else if (info.size === 0) item.errorCode = 'library.invalidAudio'
            else {
              item.hash = await hashFile(entry.path)
              item.duplicateOf = this.library.findByHash(item.hash)?.id ?? null
              const probed = await probe(entry.path)
              if (!probed.hasAudio || probed.durationMs <= 0) item.errorCode = 'library.invalidAudio'
              item.durationMs = probed.durationMs
              item.suggestion = suggest({
                relPath: entry.relPath,
                rootName: entry.rootName,
                durationMs: probed.durationMs,
                meta: probed.meta,
                tabs,
                language: context.language,
                fallback: context.fallback
              })
            }
          }
        } catch (error) {
          logger.warn(`Scan failed for ${entry.path}`, error)
          item.errorCode = isAppError(error) ? error.code : 'library.importFailed'
        }
        items[index] = item
        onProgress({ phase: 'scan', done: ++done, total: entries.length, current: item.fileName })
      })

      // The same file picked twice (e.g. copies in two folders) is imported only once.
      const seen = new Set<string>()
      for (const item of items) {
        if (!item.hash || item.errorCode) continue
        if (seen.has(item.hash) && !item.duplicateOf) item.errorCode = 'library.duplicateInBatch'
        seen.add(item.hash)
      }
      items.sort((a, b) => a.relPath.localeCompare(b.relPath, undefined, { numeric: true }))
      return { items, roots }
    } finally {
      this.running = false
    }
  }

  /** Imports the files the DM kept in the review popup, with the titles, kinds, tabs and tags they chose. */
  async importReviewed(items: ReviewedImportItem[], onProgress: (p: ImportProgress) => void): Promise<ImportResult> {
    if (this.running) throw new AppError('import.busy')
    this.running = true
    this.cancelled = false
    const result: ImportResult = { imported: [], duplicates: [], failed: [], createdTabIds: [], cancelled: false }
    try {
      // Create each new tab once; reuse a tab that already has that name.
      const tabIds = new Map<string, string>()
      for (const item of items) {
        if (item.tab.type !== 'new' || item.kind === 'sfx') continue
        const key = item.tab.name.trim().toLowerCase()
        if (tabIds.has(key)) continue
        const existing = this.library
          .view()
          .tabs.find((t) => (typeof t.name === 'string' ? [t.name] : [t.name.th, t.name.en]).some((n) => n.toLowerCase() === key))
        if (existing) tabIds.set(key, existing.id)
        else {
          const tab = this.library.createTab(item.tab.name.trim(), 'music', '#c9a227')
          tabIds.set(key, tab.id)
          result.createdTabIds.push(tab.id)
        }
      }
      const tabFor = (target: TabTarget): string | null =>
        target.type === 'existing' ? target.tabId : target.type === 'new' ? (tabIds.get(target.name.trim().toLowerCase()) ?? null) : null

      let done = 0
      onProgress({ phase: 'import', done, total: items.length, current: '' })
      await runPool(
        items,
        IMPORT_CONCURRENCY,
        async (item) => {
          const name = basename(item.path)
          try {
            await this.importReviewedOne(item, tabFor(item.tab), result)
          } catch (error) {
            logger.warn(`Import failed for ${item.path}`, error)
            result.failed.push({ name, code: isAppError(error) ? error.code : 'library.importFailed' })
          }
          onProgress({ phase: 'import', done: ++done, total: items.length, current: name })
        },
        () => this.cancelled
      )
      result.cancelled = this.cancelled
      return result
    } finally {
      this.running = false
      this.cancelled = false
    }
  }

  private async importReviewedOne(item: ReviewedImportItem, tabId: string | null, result: ImportResult): Promise<void> {
    const name = basename(item.path)
    const existing = this.library.findByHash(item.hash)
    if (existing) {
      result.duplicates.push({ name, existingId: existing.id })
      if (tabId && existing.kind !== 'sfx') this.library.addTracksToTab(tabId, [existing.id])
      return
    }
    const info = await stat(item.path).catch(() => null)
    if (!info) {
      result.failed.push({ name, code: 'library.fileMissing' })
      return
    }
    const probed = await probe(item.path)
    const gainDb = normalizationGain(await measureLoudness(item.path))
    const id = randomUUID()
    const fileName = `${id}${extname(item.path).toLowerCase()}`
    await copyFile(item.path, join(this.paths.filesDir, fileName))
    this.library.addTrack({
      id,
      title: item.title,
      kind: item.kind,
      source: 'user',
      file: fileName,
      originalName: name,
      durationMs: probed.durationMs,
      gainDb,
      volume: 1,
      tags: [...new Set(item.tags)],
      hash: item.hash,
      hidden: false,
      favorite: false,
      createdAt: Date.now()
    })
    if (item.kind === 'sfx') this.library.createPad(id, item.title.slice(0, 60), item.sfxCategory ?? 'other')
    else if (tabId) this.library.addTracksToTab(tabId, [id])
    result.imported.push(id)
  }

  async run(request: ImportRequest, onProgress: (p: ImportProgress) => void): Promise<ImportResult> {
    if (this.running) throw new AppError('import.busy')
    this.running = true
    try {
      return await this.runInner(request, onProgress)
    } finally {
      this.running = false
    }
  }

  private async runInner(request: ImportRequest, onProgress: (p: ImportProgress) => void): Promise<ImportResult> {
    const result: ImportResult = { imported: [], duplicates: [], failed: [], createdTabIds: [], cancelled: false }
    const candidates: Candidate[] = []

    for (const path of request.paths) {
      let info
      try {
        info = await stat(path)
      } catch {
        result.failed.push({ name: basename(path), code: 'library.fileMissing' })
        continue
      }
      if (info.isDirectory()) {
        const files: string[] = []
        await collectFolder(path, 0, files)
        let tabId = request.tabId
        // A folder imported as music or ambience without a target tab becomes its own tab.
        if (!tabId && request.kind !== 'sfx' && files.length > 0) {
          const tab = this.library.createTab(basename(path).slice(0, 60) || 'Folder', 'music', '#c9a227')
          tabId = tab.id
          result.createdTabIds.push(tab.id)
        }
        for (const file of files) candidates.push({ path: file, tabId, explicit: false })
      } else {
        candidates.push({ path, tabId: request.tabId, explicit: true })
      }
    }

    let done = 0
    for (const candidate of candidates) {
      onProgress({ phase: 'import', done, total: candidates.length, current: basename(candidate.path) })
      try {
        await this.importOne(candidate, request, result)
      } catch (error) {
        const code = isAppError(error) ? error.code : 'library.importFailed'
        logger.warn(`Import failed for ${candidate.path}`, error)
        result.failed.push({ name: basename(candidate.path), code })
      }
      done++
    }
    onProgress({ phase: 'import', done, total: candidates.length, current: '' })
    return result
  }

  private async importOne(candidate: Candidate, request: ImportRequest, result: ImportResult): Promise<void> {
    const name = basename(candidate.path)
    if (!isSupportedAudio(candidate.path)) {
      if (candidate.explicit) result.failed.push({ name, code: 'library.unsupportedFormat' })
      return
    }
    const info = await stat(candidate.path)
    if (info.size > MAX_IMPORT_BYTES) {
      result.failed.push({ name, code: 'library.tooLarge' })
      return
    }
    if (info.size === 0) {
      result.failed.push({ name, code: 'library.invalidAudio' })
      return
    }

    const hash = await hashFile(candidate.path)
    const existing = this.library.findByHash(hash)
    if (existing) {
      result.duplicates.push({ name, existingId: existing.id })
      if (candidate.tabId && existing.kind !== 'sfx') this.library.addTracksToTab(candidate.tabId, [existing.id])
      return
    }

    const probed = await probe(candidate.path)
    if (!probed.hasAudio || probed.durationMs <= 0) {
      result.failed.push({ name, code: 'library.invalidAudio' })
      return
    }
    const gainDb = normalizationGain(await measureLoudness(candidate.path))

    const id = randomUUID()
    const fileName = `${id}${extname(candidate.path).toLowerCase()}`
    await copyFile(candidate.path, join(this.paths.filesDir, fileName))

    const title = titleFromFileName(candidate.path)
    this.library.addTrack({
      id,
      title,
      kind: request.kind,
      source: 'user',
      file: fileName,
      originalName: name,
      durationMs: probed.durationMs,
      gainDb,
      volume: 1,
      tags: [],
      hash,
      hidden: false,
      favorite: false,
      createdAt: Date.now()
    })
    if (request.kind === 'sfx') {
      this.library.createPad(id, title.slice(0, 60), request.sfxCategory ?? 'other')
    } else if (candidate.tabId) {
      this.library.addTracksToTab(candidate.tabId, [id])
    }
    result.imported.push(id)
  }
}
