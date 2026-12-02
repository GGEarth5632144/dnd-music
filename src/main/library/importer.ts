import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, readdir, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import {
  MAX_IMPORT_BYTES,
  SUPPORTED_EXTENSIONS,
  type ImportProgress,
  type ImportResult,
  type SfxCategory,
  type TrackKind
} from '@shared/types'
import { AppError, isAppError } from '../errors'
import { measureLoudness, normalizationGain, probe } from '../ffmpeg'
import { logger } from '../logger'
import type { AppPaths } from '../paths'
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
    const result: ImportResult = { imported: [], duplicates: [], failed: [], createdTabIds: [] }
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
      onProgress({ done, total: candidates.length, current: basename(candidate.path) })
      try {
        await this.importOne(candidate, request, result)
      } catch (error) {
        const code = isAppError(error) ? error.code : 'library.importFailed'
        logger.warn(`Import failed for ${candidate.path}`, error)
        result.failed.push({ name: basename(candidate.path), code })
      }
      done++
    }
    onProgress({ done, total: candidates.length, current: '' })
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
