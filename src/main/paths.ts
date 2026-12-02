import { join } from 'node:path'
import { app } from 'electron'
import { resolveLibraryRoot } from './library/location'

export interface AppPaths {
  userData: string
  settingsFile: string
  tokenFile: string
  logsDir: string
  /** Kept in %LOCALAPPDATA% so OneDrive (which often redirects Documents) never syncs large audio files. */
  libraryRoot: string
  libraryFile: string
  filesDir: string
  defaultLibrary: string
  /** Where the library lives when the DM has not moved it. */
  defaultLibraryRoot?: string
  /** A moved library folder that could not be found at startup (e.g. an unplugged drive). */
  libraryMissing?: string | null
}

let cached: AppPaths | null = null

export function getPaths(): AppPaths {
  if (cached) return cached
  const userData = app.getPath('userData')
  const localBase = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'DND Music') : join(userData, 'local')
  const defaultLibraryRoot = join(localBase, 'Library')
  const location = resolveLibraryRoot(userData, defaultLibraryRoot)
  const libraryRoot = location.root
  cached = {
    defaultLibraryRoot,
    libraryMissing: location.missing,
    userData,
    settingsFile: join(userData, 'settings.json'),
    tokenFile: join(userData, 'bot-token.bin'),
    logsDir: app.getPath('logs'),
    libraryRoot,
    libraryFile: join(libraryRoot, 'library.json'),
    filesDir: join(libraryRoot, 'files'),
    defaultLibrary: app.isPackaged
      ? join(process.resourcesPath, 'default-library')
      : join(app.getAppPath(), 'resources', 'default-library')
  }
  return cached
}
