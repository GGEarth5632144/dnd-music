import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { safeStorage } from 'electron'
import { AppError } from './errors'
import { logger } from './logger'

/**
 * The bot token is encrypted with the OS key store (Windows DPAPI via Electron safeStorage)
 * and never written to the library, settings or logs.
 */
export function normalizeToken(raw: string): string {
  return raw.trim().replace(/^Bot\s+/i, '').replace(/^["']|["']$/g, '')
}

export function saveToken(path: string, token: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw new AppError('token.storageUnavailable')
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, safeStorage.encryptString(token))
}

export function loadToken(path: string): string | null {
  if (!existsSync(path)) return null
  try {
    return safeStorage.decryptString(readFileSync(path))
  } catch (error) {
    logger.error('Stored bot token could not be decrypted; setup will run again', error)
    return null
  }
}

export function clearToken(path: string): void {
  rmSync(path, { force: true })
}
