import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises'
import { existsSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import { basename, isAbsolute, join, parse, relative, resolve } from 'node:path'
import type { LibraryMoveProgress } from '@shared/types'
import { AppError } from '../errors'
import { logger } from '../logger'

/**
 * The library (library.json + files/) lives in %LOCALAPPDATA%\DND Music\Library by default.
 * The DM can move it to another drive; the chosen folder is remembered in a small pointer file in userData,
 * which is read before anything else starts.
 */
export const POINTER_FILE = 'library-location.json'
/** Moving into "D:\" creates "D:\DND Music Library" rather than spilling files over the drive root. */
export const LIBRARY_FOLDER_NAME = 'DND Music Library'

export interface ResolvedLocation {
  root: string
  isDefault: boolean
  /** The pointer names a folder that is not there (e.g. an unplugged USB drive). */
  missing: string | null
}

export function resolveLibraryRoot(userData: string, defaultRoot: string): ResolvedLocation {
  const pointer = join(userData, POINTER_FILE)
  if (!existsSync(pointer)) return { root: defaultRoot, isDefault: true, missing: null }
  try {
    const { path } = JSON.parse(readFileSync(pointer, 'utf8')) as { path?: unknown }
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('invalid pointer')
    if (samePath(path, defaultRoot)) return { root: defaultRoot, isDefault: true, missing: null }
    if (existsSync(join(path, 'library.json'))) return { root: path, isDefault: false, missing: null }
    logger.warn(`Library folder ${path} is missing; using the default location for this session`)
    return { root: defaultRoot, isDefault: true, missing: path }
  } catch (error) {
    logger.warn('Library location pointer is unreadable; using the default location', error)
    return { root: defaultRoot, isDefault: true, missing: null }
  }
}

export function writeLibraryPointer(userData: string, root: string, defaultRoot: string): void {
  const pointer = join(userData, POINTER_FILE)
  if (samePath(root, defaultRoot)) {
    rmSync(pointer, { force: true })
    return
  }
  const tmp = `${pointer}.tmp`
  writeFileSync(tmp, JSON.stringify({ path: root }, null, 2))
  renameSync(tmp, pointer)
}

export function samePath(a: string, b: string): boolean {
  return resolve(a).toLowerCase() === resolve(b).toLowerCase()
}

function isInside(child: string, parent: string): boolean {
  const rel = relative(resolve(parent), resolve(child))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export function freeBytes(path: string): number | null {
  try {
    // Walk up to the nearest folder that exists (the target may not be created yet).
    let probe = resolve(path)
    while (!existsSync(probe) && parse(probe).root !== probe) probe = resolve(probe, '..')
    const s = statfsSync(probe)
    return Number(s.bavail) * Number(s.bsize)
  } catch {
    return null
  }
}

interface FileEntry {
  rel: string
  size: number
}

async function listFiles(root: string, sub = ''): Promise<FileEntry[]> {
  const dir = join(root, sub)
  if (!existsSync(dir)) return []
  const out: FileEntry[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = sub ? join(sub, entry.name) : entry.name
    if (entry.isDirectory()) out.push(...(await listFiles(root, rel)))
    else if (entry.isFile()) out.push({ rel, size: (await stat(join(root, rel))).size })
  }
  return out
}

export async function measureLibrary(root: string): Promise<{ sizeBytes: number; fileCount: number }> {
  const files = await listFiles(root)
  return { sizeBytes: files.reduce((sum, f) => sum + f.size, 0), fileCount: files.length }
}

/** The library folder that moving into `picked` would create. */
export function targetFor(picked: string): string {
  return basename(resolve(picked)).toLowerCase() === LIBRARY_FOLDER_NAME.toLowerCase() ? resolve(picked) : join(resolve(picked), LIBRARY_FOLDER_NAME)
}

/**
 * Copies the whole library to `to`, verifies every file's size, and only then returns. The old folder is
 * left untouched; the caller switches the pointer and deletes it afterwards. On any failure the partial
 * copy is removed and the library keeps working from `from`.
 */
export async function copyLibrary(from: string, to: string, onProgress: (p: LibraryMoveProgress) => void): Promise<void> {
  if (samePath(from, to)) throw new AppError('library.sameLocation')
  if (isInside(to, from) || isInside(from, to)) throw new AppError('library.nestedLocation')
  if (existsSync(to) && (await readdir(to)).length > 0) throw new AppError('library.targetNotEmpty')

  const files = await listFiles(from)
  // library.json goes last, so a half-finished copy never looks like a complete library.
  files.sort((a, b) => Number(a.rel === 'library.json') - Number(b.rel === 'library.json'))
  const bytesTotal = files.reduce((sum, f) => sum + f.size, 0)
  const free = freeBytes(to)
  if (free !== null && free < bytesTotal * 1.05 + 50 * 1024 * 1024) {
    throw new AppError('library.notEnoughSpace', { needMb: Math.ceil(bytesTotal / 1024 / 1024), freeMb: Math.floor(free / 1024 / 1024) })
  }

  let bytesDone = 0
  try {
    await mkdir(to, { recursive: true })
    for (const [index, file] of files.entries()) {
      const target = join(to, file.rel)
      await mkdir(resolve(target, '..'), { recursive: true })
      await copyFile(join(from, file.rel), target)
      bytesDone += file.size
      onProgress({ phase: 'copy', done: index + 1, total: files.length, bytesDone, bytesTotal })
    }
    onProgress({ phase: 'verify', done: 0, total: files.length, bytesDone, bytesTotal })
    for (const file of files) {
      const copied = statSync(join(to, file.rel), { throwIfNoEntry: false })
      if (!copied || copied.size !== file.size) throw new AppError('library.verifyFailed', { file: file.rel })
    }
  } catch (error) {
    await rm(to, { recursive: true, force: true }).catch(() => undefined)
    if (error instanceof AppError) throw error
    logger.error('Library copy failed', error)
    throw new AppError('library.moveFailed')
  }
}

/** Best-effort removal of the old library after a successful move (files may be briefly locked on Windows). */
export async function removeOldLibrary(root: string): Promise<boolean> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await rm(root, { recursive: true, force: true })
      return true
    } catch (error) {
      if (attempt === 4) logger.warn(`Could not delete the old library folder ${root}`, error)
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)))
    }
  }
  return false
}
