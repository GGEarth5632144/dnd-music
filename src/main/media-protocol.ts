import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { Readable } from 'node:stream'
import { protocol } from 'electron'
import type { LibraryService } from './library/service'

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac'
}

/** Must run before app 'ready'. */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }
  ])
}

/**
 * Serves library audio to the renderer's preview player as media://track/<id>, with HTTP range support.
 * Only files known to the library can be served, never arbitrary paths.
 */
export function handleMediaProtocol(library: LibraryService): void {
  protocol.handle('media', async (request) => {
    const url = new URL(request.url)
    if (url.hostname === 'scene') {
      // media://scene/<sceneId>: the scene's background picture (the query only busts the cache).
      const sceneId = decodeURIComponent(url.pathname.replace(/^\//, ''))
      const scene = library.view().scenes.find((s) => s.id === sceneId)
      const path = scene ? library.sceneImagePath(scene) : null
      if (!path) return new Response('Not found', { status: 404 })
      const body = Readable.toWeb(createReadStream(path)) as ReadableStream
      return new Response(body, { status: 200, headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=31536000' } })
    }
    if (url.hostname !== 'track') return new Response('Not found', { status: 404 })
    const track = library.findTrack(decodeURIComponent(url.pathname.replace(/^\//, '')))
    if (!track) return new Response('Not found', { status: 404 })
    const path = library.trackPath(track)
    let size: number
    try {
      size = (await stat(path)).size
    } catch {
      return new Response('Not found', { status: 404 })
    }
    const type = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
    const range = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') ?? '')
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : size - Number(range[2])
      let end = range[1] && range[2] ? Number(range[2]) : size - 1
      start = Math.max(0, start)
      end = Math.min(size - 1, end)
      if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
      const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream
      return new Response(body, {
        status: 206,
        headers: {
          'Content-Type': type,
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${size}`,
          'Accept-Ranges': 'bytes'
        }
      })
    }
    const body = Readable.toWeb(createReadStream(path)) as ReadableStream
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' }
    })
  })
}
