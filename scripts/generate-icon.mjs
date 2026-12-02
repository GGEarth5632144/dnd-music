// Renders the app icon (gold hex token with a music note) to build/icon.png and resources/icon.png.
// Pure Node: a tiny rasterizer with 4x4 supersampling and a minimal PNG encoder.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SIZE = 512
const SS = 4

const BG = [23, 22, 42]
const GOLD = [214, 166, 64]
const DARK = [31, 28, 54]

function insideRoundRect(x, y, size, radius) {
  const cx = Math.min(Math.max(x, radius), size - radius)
  const cy = Math.min(Math.max(y, radius), size - radius)
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2
}

function hexPoints(cx, cy, r) {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
  })
}

function insidePolygon(x, y, pts) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]
    const [xj, yj] = pts[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function insideEllipse(x, y, cx, cy, rx, ry, angle) {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const dx = x - cx
  const dy = y - cy
  const u = dx * cos + dy * sin
  const v = -dx * sin + dy * cos
  return (u / rx) ** 2 + (v / ry) ** 2 <= 1
}

const outerHex = hexPoints(256, 256, 200)
const innerHex = hexPoints(256, 256, 168)
const flag = [
  [282, 150],
  [352, 196],
  [352, 246],
  [282, 204]
]

function colorAt(x, y) {
  if (!insideRoundRect(x, y, SIZE, 112)) return null
  let color = BG
  if (insidePolygon(x, y, outerHex)) color = GOLD
  if (insidePolygon(x, y, innerHex)) color = DARK
  const note =
    insideEllipse(x, y, 232, 338, 50, 38, -0.35) ||
    (x >= 258 && x <= 282 && y >= 150 && y <= 336) ||
    insidePolygon(x, y, flag)
  if (note && insidePolygon(x, y, innerHex)) color = GOLD
  return color
}

const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1))
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0
  for (let x = 0; x < SIZE; x++) {
    let r = 0
    let g = 0
    let b = 0
    let a = 0
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const c = colorAt(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS)
        if (!c) continue
        r += c[0]
        g += c[1]
        b += c[2]
        a += 1
      }
    }
    const o = y * (SIZE * 4 + 1) + 1 + x * 4
    raw[o] = a ? Math.round(r / a) : 0
    raw[o + 1] = a ? Math.round(g / a) : 0
    raw[o + 2] = a ? Math.round(b / a) : 0
    raw[o + 3] = Math.round((a / (SS * SS)) * 255)
  }
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
])

for (const target of [join(root, 'build', 'icon.png'), join(root, 'resources', 'icon.png')]) {
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, png)
  console.log(`wrote ${target} (${png.length} bytes)`)
}
