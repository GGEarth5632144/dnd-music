// Builds the default starter pack in resources/default-library from the CC0 files listed in
// scripts/pack-sources.json. Usage:
//   npm run generate:pack -- --src "C:\path\to\Kardia Sound"
// (default source folder: scripts/.pack-src, which is git-ignored).
//
// Every file is converted to 48 kHz stereo Ogg Opus, measured for loudness, and recorded in manifest.json
// together with the SHA-256 of the ORIGINAL file (sourceHash). The app copies that hash onto the built-in
// track, so when the DM later imports the same source folder these files show up as duplicates.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ffmpegPath from 'ffmpeg-static'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'resources', 'default-library')
const sourcesFile = join(root, 'scripts', 'pack-sources.json')
const srcArg = process.argv.indexOf('--src')
const sourcesDir = srcArg > 0 ? resolve(process.argv[srcArg + 1]) : join(root, 'scripts', '.pack-src')
const PACK_VERSION = 3
const TARGET_LUFS = -18
const SFX_CATEGORIES = new Set(['combat', 'magic', 'nature', 'town', 'other'])

const TABS = [
  { id: 'builtin.town', name: { th: 'เมือง', en: 'Town' }, icon: 'castle', color: '#2563eb', ambience: ['builtin.amb.outdoors'] },
  { id: 'builtin.shop', name: { th: 'ร้านค้า', en: 'Shop' }, icon: 'store', color: '#059669', ambience: [] },
  { id: 'builtin.tavern', name: { th: 'โรงเตี๊ยม', en: 'Tavern' }, icon: 'beer', color: '#d97706', ambience: ['builtin.amb.tavern-crowd', 'builtin.amb.fire'] },
  { id: 'builtin.guild', name: { th: 'กิลด์', en: 'Guild' }, icon: 'shield', color: '#b45309', ambience: [] },
  { id: 'builtin.travel', name: { th: 'เดินทาง', en: 'Travel' }, icon: 'tree', color: '#65a30d', ambience: ['builtin.amb.forest'] },
  { id: 'builtin.dungeon', name: { th: 'ดันเจี้ยน', en: 'Dungeon' }, icon: 'skull', color: '#78716c', ambience: ['builtin.amb.dungeon'] },
  { id: 'builtin.combat', name: { th: 'ต่อสู้', en: 'Combat' }, icon: 'swords', color: '#dc2626', ambience: [] },
  { id: 'builtin.boss', name: { th: 'บอส', en: 'Boss' }, icon: 'crown', color: '#9333ea', ambience: ['builtin.amb.dark-1'] },
  { id: 'builtin.mystery', name: { th: 'ลึกลับ', en: 'Mystery' }, icon: 'ghost', color: '#4f46e5', ambience: ['builtin.amb.dark-5'] },
  { id: 'builtin.rest', name: { th: 'พักผ่อน', en: 'Rest' }, icon: 'tent', color: '#c9a227', ambience: ['builtin.amb.fire', 'builtin.amb.night'] }
]

function ffmpeg(args) {
  const result = spawnSync(ffmpegPath, ['-hide_banner', '-y', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}\n${result.stderr.slice(-2000)}`)
  return result.stderr
}

function measure(file) {
  // EBU R128 integrated loudness needs at least one 400 ms block; very short SFX are padded with silence
  // for the measurement only (silent blocks fall below the gate, so the padding barely moves the result).
  const info = ffmpeg(['-i', file, '-af', 'apad=whole_dur=1,ebur128=framelog=quiet', '-f', 'null', '-'])
  const d = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(info)
  const durationMs = d ? Math.round((Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3])) * 1000) : 0
  const summary = info.slice(info.lastIndexOf('Integrated loudness:'))
  const lufs = Number(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/.exec(summary)?.[1])
  const gainDb = Number.isFinite(lufs) && lufs > -70 ? Math.max(-12, Math.min(12, Math.round((TARGET_LUFS - lufs) * 10) / 10)) : 0
  return { durationMs, gainDb }
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

/**
 * Ambience is converted untouched so loops stay seamless. SFX get leading silence trimmed so the pad
 * fires the instant it is pressed. Loudness is not baked in: the measured gainDb is applied at playback.
 */
function convert(source, target, kind) {
  mkdirSync(dirname(target), { recursive: true })
  const filters = kind === 'sfx' ? ['-af', 'silenceremove=start_periods=1:start_threshold=-60dB'] : []
  ffmpeg(['-i', source, '-map', '0:a:0', '-vn', ...filters, '-ac', '2', '-ar', '48000', '-c:a', 'libopus', '-b:a', kind === 'sfx' ? '128k' : '96k', target])
}

if (!existsSync(sourcesDir)) {
  console.error(`Source folder not found: ${sourcesDir}\nPass it with --src "<folder>".`)
  process.exit(1)
}

const sources = JSON.parse(readFileSync(sourcesFile, 'utf8'))
const tabIds = new Set(TABS.map((t) => t.id))

function creditFor(item) {
  const shared = item.credit ? sources.credits[item.credit] : null
  if (item.credit && !shared) throw new Error(`${item.id}: unknown credit "${item.credit}"`)
  const author = item.author ?? shared?.author
  const sourceUrl = item.sourceUrl ?? shared?.sourceUrl
  if (!author || !sourceUrl?.startsWith('https://')) throw new Error(`${item.id}: author and https sourceUrl are required`)
  return { license: 'CC0-1.0', author, sourceUrl }
}

rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

const tracks = []
const sfxPads = []
const seenHashes = new Set()

function addTrack(item, kind, title, tabs) {
  const source = join(sourcesDir, item.src)
  if (!existsSync(source)) throw new Error(`${item.id}: missing source file ${source}`)
  for (const tab of tabs) if (!tabIds.has(tab)) throw new Error(`${item.id}: unknown tab ${tab}`)
  const sourceHash = sha256(source)
  if (seenHashes.has(sourceHash)) throw new Error(`${item.id}: same file listed twice`)
  seenHashes.add(sourceHash)
  const prefix = kind === 'sfx' ? 'sfx' : 'amb'
  const file = `${kind}/${item.id}.ogg`
  const target = join(outDir, file)
  convert(source, target, kind)
  const track = { id: `builtin.${prefix}.${item.id}`, file, title, kind, tabs, ...measure(target), ...creditFor(item), sourceHash }
  tracks.push(track)
  console.log(`${kind.padEnd(8)} ${track.id.padEnd(28)} ${(track.durationMs / 1000).toFixed(2).padStart(7)} s  ${track.gainDb} dB`)
  return track
}

for (const item of sources.ambience) addTrack(item, 'ambience', item.title, item.tabs ?? [])

const usedSlots = new Set()
for (const item of sources.sfx) {
  if (!SFX_CATEGORIES.has(item.category)) throw new Error(`${item.id}: unknown category ${item.category}`)
  const slot = item.slot ?? null
  if (slot !== null) {
    if (usedSlots.has(slot)) throw new Error(`${item.id}: slot ${slot} used twice`)
    usedSlots.add(slot)
  }
  const track = addTrack(item, 'sfx', item.label.en, [])
  sfxPads.push({ id: `${track.id}.pad`, trackId: track.id, label: item.label, category: item.category, slot })
}

const shipped = new Set(tracks.map((t) => t.id))
for (const tab of TABS) {
  for (const id of tab.ambience) {
    if (!shipped.has(id)) throw new Error(`${tab.id}: ambience ${id} is not in the pack`)
    if (!tracks.find((t) => t.id === id).tabs.includes(tab.id)) throw new Error(`${tab.id}: ambience ${id} is not a member of the tab`)
  }
}

const manifest = {
  version: PACK_VERSION,
  tabs: TABS.map(({ id, name, icon, color, ambience }) => ({ id, name, icon, color, mode: 'shuffle', ambience })),
  tracks,
  sfxPads
}
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')

const credits = tracks.map((t) => `- ${t.title}: ${t.author}, ${t.license}, ${t.sourceUrl}`).join('\n')
writeFileSync(
  join(outDir, 'CREDITS.md'),
  `# Default pack credits\n\nAll sounds are CC0 (public domain). Credit is not required but is given with thanks.\n\n${credits}\n`
)
console.log(`manifest written: ${tracks.length} tracks, ${sfxPads.length} pads`)
