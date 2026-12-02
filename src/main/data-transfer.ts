import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import yauzl from 'yauzl'
import yazl from 'yazl'
import { LibrarySchema, SettingsSchema, type Library, type Settings, type TransferProgress } from '@shared/types'
import { AppError } from './errors'
import { logger } from './logger'
import { sanitizeScene } from './library/scenes'
import { migrateLibrary } from './migrate'

/**
 * A whole setup in one file (.dndmusic, a zip): library.json, settings.json, scene pictures and optionally the
 * audio files. Used to move to another PC, keep an extra backup, or hand a set of scenes to another DM.
 */
export const TRANSFER_EXTENSION = 'dndmusic'
const FORMAT = 'dnd-music-setup'
const SAFE_NAME = /^[\w .()-]{1,200}$/

interface TransferManifest {
  format: typeof FORMAT
  version: 1
  appVersion: string
  createdAt: number
  includesAudio: boolean
}

export interface TransferPaths {
  libraryRoot: string
  filesDir: string
  sceneImagesDir: string
}

function listDir(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && SAFE_NAME.test(e.name))
    .map((e) => e.name)
}

export async function exportSetup(
  target: string,
  data: { library: Library; settings: Settings; appVersion: string; includeAudio: boolean },
  paths: TransferPaths,
  onProgress: (p: TransferProgress) => void
): Promise<void> {
  const zip = new yazl.ZipFile()
  const manifest: TransferManifest = {
    format: FORMAT,
    version: 1,
    appVersion: data.appVersion,
    createdAt: Date.now(),
    includesAudio: data.includeAudio
  }
  zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2)), 'manifest.json')
  zip.addBuffer(Buffer.from(JSON.stringify(data.library, null, 2)), 'library.json')
  zip.addBuffer(Buffer.from(JSON.stringify(data.settings, null, 2)), 'settings.json')
  const images = listDir(paths.sceneImagesDir)
  for (const name of images) zip.addFile(join(paths.sceneImagesDir, name), `scene-images/${name}`, { compress: false })
  const wanted = new Set(data.library.tracks.filter((t) => t.source === 'user').map((t) => t.file))
  const audio = data.includeAudio ? listDir(paths.filesDir).filter((name) => wanted.has(name)) : []
  // Audio is already compressed; storing it as is keeps export fast.
  for (const name of audio) zip.addFile(join(paths.filesDir, name), `files/${name}`, { compress: false })
  // Progress is counted in bytes written (yazl reports nothing per entry); audio dominates, stored uncompressed.
  const sizeOf = (file: string): number => {
    try {
      return statSync(file).size
    } catch {
      return 0
    }
  }
  const total = Math.max(
    1,
    images.reduce((sum, name) => sum + sizeOf(join(paths.sceneImagesDir, name)), 0) + audio.reduce((sum, name) => sum + sizeOf(join(paths.filesDir, name)), 0)
  )
  let written = 0
  let reported = 0
  const partial = `${target}.partial`
  await new Promise<void>((resolve, reject) => {
    const out = createWriteStream(partial)
    out.on('close', () => resolve())
    out.on('error', reject)
    zip.outputStream.on('data', (chunk: Buffer) => {
      written += chunk.length
      // About every 1%, not for each 64 KB chunk.
      if (written - reported >= total / 100) {
        reported = written
        onProgress({ phase: 'pack', done: Math.min(written, total), total })
      }
    })
    zip.outputStream.on('error', reject)
    zip.outputStream.pipe(out)
    zip.end()
  }).catch((error: unknown) => {
    rmSync(partial, { force: true })
    throw error
  })
  renameSync(partial, target)
  onProgress({ phase: 'done', done: total, total })
}

interface ReadSetup {
  manifest: TransferManifest
  library: Library
  settings: Settings | null
  /** Entries to extract: zip entry name and the folder it goes to. */
  files: { entry: string; name: string; kind: 'audio' | 'image' }[]
}

function openZip(path: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) =>
    yauzl.open(path, { lazyEntries: true, autoClose: false }, (error, zip) => (error || !zip ? reject(error) : resolve(zip)))
  )
}

function readEntry(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error || !stream) return reject(error)
      const chunks: Buffer[] = []
      stream.on('data', (c: Buffer) => chunks.push(c))
      stream.on('end', () => resolve(Buffer.concat(chunks)))
      stream.on('error', reject)
    })
  })
}

function extractEntry(zip: yauzl.ZipFile, entry: yauzl.Entry, to: string): Promise<void> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error || !stream) return reject(error)
      const out = createWriteStream(to)
      out.on('close', () => resolve())
      out.on('error', reject)
      stream.on('error', reject)
      stream.pipe(out)
    })
  })
}

/** Walks every entry once; `visit` decides what to do with each. Entry names are checked against zip-slip. */
async function walk(zip: yauzl.ZipFile, visit: (entry: yauzl.Entry) => Promise<void>): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    zip.on('entry', (entry: yauzl.Entry) => {
      visit(entry).then(
        () => zip.readEntry(),
        (error: unknown) => reject(error)
      )
    })
    zip.on('end', () => resolve())
    zip.on('error', reject)
    zip.readEntry()
  })
}

function classify(name: string): { kind: 'json' | 'audio' | 'image'; file: string } | null {
  if (name === 'manifest.json' || name === 'library.json' || name === 'settings.json') return { kind: 'json', file: name }
  const match = /^(files|scene-images)\/([^/\\]+)$/.exec(name)
  if (!match || !SAFE_NAME.test(match[2]!) || match[2]!.startsWith('.')) return null
  return { kind: match[1] === 'files' ? 'audio' : 'image', file: match[2]! }
}

/** Reads and validates a setup file without changing anything on disk. */
export async function readSetup(path: string): Promise<ReadSetup> {
  let zip: yauzl.ZipFile
  try {
    zip = await openZip(path)
  } catch {
    throw new AppError('data.importInvalid')
  }
  const json = new Map<string, Buffer>()
  const files: ReadSetup['files'] = []
  try {
    await walk(zip, async (entry) => {
      const kind = classify(entry.fileName)
      if (!kind) return
      if (kind.kind === 'json') {
        if (entry.uncompressedSize > 200 * 1024 * 1024) throw new AppError('data.importInvalid')
        json.set(kind.file, await readEntry(zip, entry))
      } else files.push({ entry: entry.fileName, name: kind.file, kind: kind.kind })
    })
  } finally {
    zip.close()
  }
  const parse = (name: string): unknown => {
    const buf = json.get(name)
    if (!buf) return undefined
    try {
      return JSON.parse(buf.toString('utf8')) as unknown
    } catch {
      throw new AppError('data.importInvalid')
    }
  }
  const manifest = parse('manifest.json') as TransferManifest | undefined
  if (!manifest || manifest.format !== FORMAT) throw new AppError('data.importInvalid')
  const library = LibrarySchema.safeParse(migrateLibrary(parse('library.json')))
  if (!library.success) throw new AppError('data.importInvalid')
  const rawSettings = parse('settings.json')
  const settings = rawSettings === undefined ? null : SettingsSchema.safeParse(rawSettings)
  return { manifest, library: library.data, settings: settings?.success ? settings.data : null, files }
}

/**
 * Builds the library that replaces the current one. Without audio in the file, songs are matched to this PC's
 * own files by content hash (the same Kardia Sound folder imported on both PCs matches), songs that cannot be
 * found are dropped, and this PC's own songs stay in the library so nothing the DM imported disappears.
 */
export function mergeImportedLibrary(imported: Library, current: Library, includesAudio: boolean): Library {
  if (includesAudio) return imported
  const byHash = new Map(current.tracks.filter((t) => t.source === 'user' && t.hash).map((t) => [t.hash!, t]))
  const tracks = imported.tracks.flatMap((t) => {
    if (t.source === 'builtin') return [t]
    const local = t.hash ? byHash.get(t.hash) : undefined
    return local ? [{ ...t, file: local.file }] : []
  })
  const kept = new Set(tracks.map((t) => t.id))
  const files = new Set(tracks.map((t) => t.file))
  for (const t of current.tracks) if (t.source === 'user' && !kept.has(t.id) && !files.has(t.file)) tracks.push(t)
  const ids = new Set(tracks.map((t) => t.id))
  const merged: Library = {
    ...imported,
    tracks,
    tabs: imported.tabs.map((tab) => ({
      ...tab,
      trackIds: tab.trackIds.filter((id) => ids.has(id)),
      ambienceIds: tab.ambienceIds.filter((id) => ids.has(id))
    })),
    sfxPads: [...imported.sfxPads.filter((p) => ids.has(p.trackId)), ...current.sfxPads.filter((p) => !imported.sfxPads.some((q) => q.id === p.id) && ids.has(p.trackId) && !p.id.startsWith('builtin.'))]
  }
  // Scenes lose the songs, loops and effects that did not come across (a scene left empty keeps the music).
  return { ...merged, scenes: merged.scenes.map((scene) => sanitizeScene(scene, merged)) }
}

/** Settings that belong to this PC (audio device, start with Windows, the Discord server's roles) are kept. */
export function mergeImportedSettings(imported: Settings, current: Settings): Settings {
  return {
    ...imported,
    previewDeviceId: current.previewDeviceId,
    launchAtLogin: current.launchAtLogin,
    dmRoleIds: current.dmRoleIds
  }
}

/** Extracts the audio files and pictures of a setup file into the library folder. */
export async function extractSetupFiles(path: string, paths: TransferPaths, onProgress: (p: TransferProgress) => void): Promise<void> {
  mkdirSync(paths.filesDir, { recursive: true })
  mkdirSync(paths.sceneImagesDir, { recursive: true })
  const zip = await openZip(path)
  let total = 0
  let done = 0
  try {
    await walk(zip, async (entry) => {
      const kind = classify(entry.fileName)
      if (kind && kind.kind !== 'json') total++
    })
  } finally {
    zip.close()
  }
  const again = await openZip(path)
  try {
    await walk(again, async (entry) => {
      const kind = classify(entry.fileName)
      if (!kind || kind.kind === 'json') return
      const dir = kind.kind === 'audio' ? paths.filesDir : paths.sceneImagesDir
      const to = join(dir, kind.file)
      const tmp = `${to}.partial`
      await extractEntry(again, entry, tmp)
      rmSync(to, { force: true })
      renameSync(tmp, to)
      onProgress({ phase: 'unpack', done: ++done, total })
    })
  } catch (error) {
    logger.error('Import extraction failed', error)
    throw new AppError('data.importFailed')
  } finally {
    again.close()
  }
}
