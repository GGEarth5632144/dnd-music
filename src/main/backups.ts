import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { LIBRARY_SCHEMA_VERSION, type BackupInfo } from '@shared/types'
import { AppError } from './errors'
import { logger } from './logger'

/**
 * Copies of library.json and settings.json, so an update (or a restore, or an import) can always be undone.
 * Audio files are not copied: no version of the app ever rewrites them, and a library can be gigabytes.
 * The bot token is not copied either: updates never touch it, and it should exist in one place only.
 */
export interface BackupPaths {
  userData: string
  settingsFile: string
  libraryFile: string
}

const KEEP = 5
const VERSION_MARKER = 'last-version.txt'

export function backupsDir(paths: Pick<BackupPaths, 'userData'>): string {
  return join(paths.userData, 'Backups')
}

function count(file: string, key: 'tracks' | 'scenes'): number | null {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    const items = data[key]
    return Array.isArray(items) ? items.length : null
  } catch {
    return null
  }
}

export function createBackup(paths: BackupPaths, reason: BackupInfo['reason'], appVersion: string, now = Date.now()): BackupInfo | null {
  const hasLibrary = existsSync(paths.libraryFile)
  const hasSettings = existsSync(paths.settingsFile)
  if (!hasLibrary && !hasSettings) return null
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-')
  let id = `${stamp}-${reason}`
  for (let n = 2; existsSync(join(backupsDir(paths), id)); n++) id = `${stamp}-${reason}-${n}`
  const dir = join(backupsDir(paths), id)
  mkdirSync(dir, { recursive: true })
  if (hasLibrary) copyFileSync(paths.libraryFile, join(dir, 'library.json'))
  if (hasSettings) copyFileSync(paths.settingsFile, join(dir, 'settings.json'))
  const info: BackupInfo = {
    id,
    createdAt: now,
    appVersion,
    reason,
    trackCount: hasLibrary ? count(paths.libraryFile, 'tracks') : null,
    sceneCount: hasLibrary ? count(paths.libraryFile, 'scenes') : null
  }
  writeFileSync(join(dir, 'backup.json'), JSON.stringify(info, null, 2), 'utf8')
  pruneBackups(paths)
  logger.info(`Backup ${id} created`)
  return info
}

export function listBackups(paths: Pick<BackupPaths, 'userData'>): BackupInfo[] {
  const root = backupsDir(paths)
  if (!existsSync(root)) return []
  const out: BackupInfo[] = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    try {
      const info = JSON.parse(readFileSync(join(root, entry.name, 'backup.json'), 'utf8')) as BackupInfo
      if (info.id === entry.name) out.push(info)
    } catch {
      // A folder without a readable backup.json is not one of ours; leave it alone.
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt)
}

/**
 * Keeps the newest few. Two copies always stay on top of those: the newest one taken before an update, and the
 * newest one in an older data format, which is the only copy an older version (rollback) can still read.
 */
function pruneBackups(paths: Pick<BackupPaths, 'userData'>): void {
  const all = listBackups(paths)
  const updates = all.filter((b) => b.reason === 'update')
  const protectedIds = new Set(
    [updates[0], updates.find((b) => libraryNeedsMigration(join(backupsDir(paths), b.id, 'library.json')))]
      .filter((b): b is BackupInfo => !!b)
      .map((b) => b.id)
  )
  const removable = all.filter((b) => !protectedIds.has(b.id))
  for (const old of removable.slice(Math.max(0, KEEP - protectedIds.size))) {
    try {
      rmSync(join(backupsDir(paths), old.id), { recursive: true, force: true })
    } catch (error) {
      logger.warn(`Could not remove old backup ${old.id}`, error)
    }
  }
}

/**
 * Puts a backup's files back. The current files are backed up first, so a restore can itself be undone.
 * The caller must stop the running services from writing (and restart the app) afterwards.
 */
export function restoreBackup(paths: BackupPaths, id: string, appVersion: string): void {
  if (!/^[\w-]+$/.test(id)) throw new AppError('backups.notFound')
  const dir = join(backupsDir(paths), id)
  if (!existsSync(join(dir, 'backup.json'))) throw new AppError('backups.notFound')
  // Read the backup first: the safety copy below prunes old backups, and that may include this one.
  const read = (name: string): Buffer | null => (existsSync(join(dir, name)) ? readFileSync(join(dir, name)) : null)
  const library = read('library.json')
  const settings = read('settings.json')
  createBackup(paths, 'restore', appVersion)
  if (library) {
    mkdirSync(join(paths.libraryFile, '..'), { recursive: true })
    writeFileSync(paths.libraryFile, library)
  }
  if (settings) writeFileSync(paths.settingsFile, settings)
  logger.info(`Backup ${id} restored`)
}

/** True when library.json is in an older format that this version will convert on load. */
function libraryNeedsMigration(file: string): boolean {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { schemaVersion?: unknown }
    return typeof raw.schemaVersion === 'number' && raw.schemaVersion < LIBRARY_SCHEMA_VERSION
  } catch {
    return false
  }
}

/** True when some backup already holds exactly this library.json. */
function libraryBackedUp(paths: BackupPaths): boolean {
  try {
    const current = readFileSync(paths.libraryFile)
    const root = backupsDir(paths)
    return listBackups(paths).some((b) => {
      try {
        return readFileSync(join(root, b.id, 'library.json')).equals(current)
      } catch {
        return false
      }
    })
  } catch {
    return false
  }
}

/**
 * Runs before any service reads its files. On the first start of a new version (including the first start
 * after updating from 2.0.x, which wrote no marker) it copies the data as the previous version left it.
 * It also backs up an old-format library that no backup holds yet: after going back to an older version and
 * updating again, the marker already names this version but the data was changed by the older one.
 */
export function backupOnVersionChange(paths: BackupPaths, appVersion: string): BackupInfo | null {
  const marker = join(paths.userData, VERSION_MARKER)
  let previous: string | null = null
  try {
    previous = readFileSync(marker, 'utf8').trim() || null
  } catch {
    previous = null
  }
  const sameVersion = previous === appVersion
  if (sameVersion && !(libraryNeedsMigration(paths.libraryFile) && !libraryBackedUp(paths))) return null
  let info: BackupInfo | null = null
  try {
    info = createBackup(paths, 'update', sameVersion ? 'older' : (previous ?? 'older'))
  } catch (error) {
    // Leave the marker alone so the next start tries again.
    logger.error('Could not back up before the update', error)
    return null
  }
  try {
    mkdirSync(paths.userData, { recursive: true })
    writeFileSync(marker, appVersion, 'utf8')
  } catch (error) {
    logger.warn('Could not write the version marker', error)
  }
  return info
}
