import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  redact: (s: string) => s
}))

import { AppError } from '../src/main/errors'
import {
  LIBRARY_FOLDER_NAME,
  POINTER_FILE,
  copyLibrary,
  measureLibrary,
  removeOldLibrary,
  resolveLibraryRoot,
  targetFor,
  writeLibraryPointer
} from '../src/main/library/location'
import type { LibraryMoveProgress } from '../src/shared/types'

let work: string
let userData: string
let defaultRoot: string

function makeLibrary(root: string): void {
  mkdirSync(join(root, 'files', 'music'), { recursive: true })
  writeFileSync(join(root, 'files', 'music', 'a.ogg'), Buffer.alloc(1000, 1))
  writeFileSync(join(root, 'files', 'music', 'b.ogg'), Buffer.alloc(2500, 2))
  writeFileSync(join(root, 'library.json'), JSON.stringify({ tracks: [] }))
}

async function errorCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise
    return undefined
  } catch (error) {
    return error instanceof AppError ? error.code : 'not-an-app-error'
  }
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'dnd-location-'))
  userData = join(work, 'userData')
  defaultRoot = join(userData, 'Library')
  mkdirSync(userData, { recursive: true })
  makeLibrary(defaultRoot)
})

afterEach(() => {
  rmSync(work, { recursive: true, force: true })
})

describe('library location pointer', () => {
  it('uses the default folder when nothing was moved', () => {
    expect(resolveLibraryRoot(userData, defaultRoot)).toEqual({ root: defaultRoot, isDefault: true, missing: null })
  })

  it('follows the pointer to a moved library', () => {
    const moved = join(work, 'D', LIBRARY_FOLDER_NAME)
    makeLibrary(moved)
    writeLibraryPointer(userData, moved, defaultRoot)
    expect(resolveLibraryRoot(userData, defaultRoot)).toEqual({ root: moved, isDefault: false, missing: null })
  })

  it('falls back to the default folder (and reports it) when the moved library is gone, keeping the pointer', () => {
    const gone = join(work, 'USB', LIBRARY_FOLDER_NAME)
    writeLibraryPointer(userData, gone, defaultRoot)
    expect(resolveLibraryRoot(userData, defaultRoot)).toEqual({ root: defaultRoot, isDefault: true, missing: gone })
    // The pointer stays, so plugging the drive back in and restarting finds the library again.
    expect(existsSync(join(userData, POINTER_FILE))).toBe(true)
  })

  it('ignores a corrupt or relative pointer', () => {
    writeFileSync(join(userData, POINTER_FILE), '{not json')
    expect(resolveLibraryRoot(userData, defaultRoot).root).toBe(defaultRoot)
    writeFileSync(join(userData, POINTER_FILE), JSON.stringify({ path: 'relative\\folder' }))
    expect(resolveLibraryRoot(userData, defaultRoot).root).toBe(defaultRoot)
  })

  it('removes the pointer when the library moves back to the default folder', () => {
    writeLibraryPointer(userData, join(work, 'D', LIBRARY_FOLDER_NAME), defaultRoot)
    writeLibraryPointer(userData, defaultRoot, defaultRoot)
    expect(existsSync(join(userData, POINTER_FILE))).toBe(false)
  })

  it('moves into a "DND Music Library" subfolder instead of spilling files over the chosen folder', () => {
    expect(targetFor(join(work, 'D'))).toBe(join(work, 'D', LIBRARY_FOLDER_NAME))
    expect(targetFor(join(work, 'D', LIBRARY_FOLDER_NAME))).toBe(join(work, 'D', LIBRARY_FOLDER_NAME))
  })
})

describe('copyLibrary', () => {
  it('copies every file, reports progress, and writes library.json last', async () => {
    const target = join(work, 'D', LIBRARY_FOLDER_NAME)
    const progress: LibraryMoveProgress[] = []
    await copyLibrary(defaultRoot, target, (p) => progress.push(p))

    expect(readFileSync(join(target, 'files', 'music', 'b.ogg'))).toEqual(Buffer.alloc(2500, 2))
    expect(await measureLibrary(target)).toEqual(await measureLibrary(defaultRoot))
    const copies = progress.filter((p) => p.phase === 'copy')
    expect(copies).toHaveLength(3)
    expect(copies.at(-1)).toMatchObject({ done: 3, total: 3, bytesDone: copies.at(-1)!.bytesTotal })
    expect(progress.at(-1)?.phase).toBe('verify')
    // The original stays until the caller has switched the pointer.
    expect(existsSync(join(defaultRoot, 'library.json'))).toBe(true)
  })

  it('refuses the same folder, a folder inside the library, and a folder that already has files', async () => {
    expect(await errorCode(copyLibrary(defaultRoot, defaultRoot, () => undefined))).toBe('library.sameLocation')
    expect(await errorCode(copyLibrary(defaultRoot, join(defaultRoot, 'files', 'x'), () => undefined))).toBe('library.nestedLocation')
    const busy = join(work, 'busy')
    mkdirSync(busy)
    writeFileSync(join(busy, 'other.txt'), 'x')
    expect(await errorCode(copyLibrary(defaultRoot, busy, () => undefined))).toBe('library.targetNotEmpty')
  })

  it('accepts an existing but empty target folder', async () => {
    const empty = join(work, 'empty')
    mkdirSync(empty)
    await copyLibrary(defaultRoot, empty, () => undefined)
    expect(existsSync(join(empty, 'library.json'))).toBe(true)
  })

  it('removes the old folder after a successful move', async () => {
    const target = join(work, 'D', LIBRARY_FOLDER_NAME)
    await copyLibrary(defaultRoot, target, () => undefined)
    expect(await removeOldLibrary(defaultRoot)).toBe(true)
    expect(existsSync(defaultRoot)).toBe(false)
    expect(existsSync(join(target, 'library.json'))).toBe(true)
  })
})
