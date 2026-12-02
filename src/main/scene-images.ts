import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { nativeImage } from 'electron'
import { AppError } from './errors'

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] as const
/** Cards are about 13rem wide; twice that covers high-DPI screens and the phone remote later on. */
const MAX_WIDTH = 640
/** About a 50-megapixel photo; anything bigger is refused rather than decoded into gigabytes of memory. */
const MAX_PIXELS = 50_000_000

/**
 * Copies a picture into the library as a small JPEG, so the scene keeps it even if the original is moved or
 * deleted, and a 20 MB photo never slows the scene bar down. Returns the new file name.
 */
export function storeSceneImage(source: string, dir: string, sceneId: string): string {
  const image = nativeImage.createFromPath(source)
  if (image.isEmpty()) throw new AppError('scenes.imageInvalid')
  const { width, height } = image.getSize()
  if (width * height > MAX_PIXELS) throw new AppError('scenes.imageInvalid')
  const resized = width > MAX_WIDTH ? image.resize({ width: MAX_WIDTH, height: Math.round((height * MAX_WIDTH) / width), quality: 'good' }) : image
  const name = `${sceneId.replace(/[^\w-]/g, '').slice(0, 60)}-${randomUUID().slice(0, 8)}.jpg`
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, name), resized.toJPEG(82))
  return name
}
