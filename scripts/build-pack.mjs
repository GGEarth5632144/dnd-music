// Builds the default starter pack in resources/default-library:
//  1. Synthesizes royalty-free ambience loops and sound effects with ffmpeg (CC0, made by this script).
//  2. Optionally converts curated CC0 / CC-BY files listed in scripts/pack-sources.json
//     (source files live in scripts/.pack-src/, which is git-ignored).
// Every file is converted to 48 kHz stereo Ogg Opus, measured for loudness, and recorded in manifest.json.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ffmpegPath from 'ffmpeg-static'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'resources', 'default-library')
const sourcesFile = join(root, 'scripts', 'pack-sources.json')
const sourcesDir = join(root, 'scripts', '.pack-src')
const PACK_VERSION = 2
const TARGET_LUFS = -18
const ALLOWED_LICENSES = new Set(['CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0'])
const GENERATED = { license: 'CC0-1.0', author: 'DND Music (generated)', sourceUrl: 'https://github.com/GGEarth5632144/dnd-music' }

const TABS = [
  { id: 'builtin.town', name: { th: 'เมือง', en: 'Town' }, icon: 'castle', color: '#2563eb', ambience: [] },
  { id: 'builtin.shop', name: { th: 'ร้านค้า', en: 'Shop' }, icon: 'store', color: '#059669', ambience: [] },
  { id: 'builtin.tavern', name: { th: 'โรงเตี๊ยม', en: 'Tavern' }, icon: 'beer', color: '#d97706', ambience: ['builtin.amb.fire'] },
  { id: 'builtin.guild', name: { th: 'กิลด์', en: 'Guild' }, icon: 'shield', color: '#b45309', ambience: [] },
  { id: 'builtin.travel', name: { th: 'เดินทาง', en: 'Travel' }, icon: 'tree', color: '#65a30d', ambience: ['builtin.amb.wind'] },
  { id: 'builtin.dungeon', name: { th: 'ดันเจี้ยน', en: 'Dungeon' }, icon: 'skull', color: '#78716c', ambience: ['builtin.amb.cave'] },
  { id: 'builtin.combat', name: { th: 'ต่อสู้', en: 'Combat' }, icon: 'swords', color: '#dc2626', ambience: [] },
  { id: 'builtin.boss', name: { th: 'บอส', en: 'Boss' }, icon: 'crown', color: '#9333ea', ambience: [] },
  { id: 'builtin.mystery', name: { th: 'ลึกลับ', en: 'Mystery' }, icon: 'ghost', color: '#4f46e5', ambience: ['builtin.amb.cave'] },
  { id: 'builtin.rest', name: { th: 'พักผ่อน', en: 'Rest' }, icon: 'tent', color: '#c9a227', ambience: ['builtin.amb.fire', 'builtin.amb.night'] }
]

const stereoNoise = (color, seconds, filters) =>
  `anoisesrc=c=${color}:a=0.6:d=${seconds}:seed=11[a];anoisesrc=c=${color}:a=0.6:d=${seconds}:seed=29[b];[a][b]amerge=inputs=2,${filters}[out0]`

const AMBIENCE = [
  {
    id: 'builtin.amb.rain',
    title: 'Rain / ฝนตก',
    file: 'ambience/rain.ogg',
    tabs: ['builtin.travel', 'builtin.rest', 'builtin.mystery'],
    graph: stereoNoise('pink', 60, 'highpass=f=350,lowpass=f=7500,volume=0.8')
  },
  {
    id: 'builtin.amb.wind',
    title: 'Wind / ลมพัด',
    file: 'ambience/wind.ogg',
    tabs: ['builtin.travel', 'builtin.boss'],
    graph: stereoNoise('brown', 60, 'lowpass=f=520,tremolo=f=0.15:d=0.7,volume=2.2')
  },
  {
    id: 'builtin.amb.ocean',
    title: 'Ocean waves / คลื่นทะเล',
    file: 'ambience/ocean.ogg',
    tabs: ['builtin.travel', 'builtin.town'],
    graph: stereoNoise('brown', 60, 'lowpass=f=1300,tremolo=f=0.1:d=0.9,volume=2')
  },
  {
    id: 'builtin.amb.cave',
    title: 'Dark cave / ถ้ำมืด',
    file: 'ambience/cave.ogg',
    tabs: ['builtin.dungeon', 'builtin.mystery', 'builtin.boss'],
    graph:
      "aevalsrc='0.22*sin(2*PI*55*t)*(0.6+0.4*sin(2*PI*0.05*t))+0.14*sin(2*PI*82.5*t)*(0.6+0.4*sin(2*PI*0.0667*t))|0.22*sin(2*PI*55.4*t)*(0.6+0.4*sin(2*PI*0.05*t))+0.14*sin(2*PI*82.2*t)*(0.6+0.4*sin(2*PI*0.0667*t))':s=48000:d=60[d];" +
      'anoisesrc=c=brown:a=0.5:d=60:seed=7,lowpass=f=260,aformat=channel_layouts=stereo[n];[d][n]amix=inputs=2:normalize=0[out0]'
  },
  {
    id: 'builtin.amb.night',
    title: 'Night crickets / กลางคืน',
    file: 'ambience/night.ogg',
    tabs: ['builtin.rest', 'builtin.mystery', 'builtin.travel'],
    graph:
      "aevalsrc='0.08*sin(2*PI*4400*t)*gt(sin(2*PI*28*t),0.3)*lt(mod(t,1.3),0.35)|0.07*sin(2*PI*4650*t)*gt(sin(2*PI*31*t),0.3)*lt(mod(t+0.6,1.7),0.4)':s=48000:d=60[c];" +
      'anoisesrc=c=brown:a=0.3:d=60:seed=5,lowpass=f=400,aformat=channel_layouts=stereo[n];[c][n]amix=inputs=2:normalize=0[out0]'
  },
  {
    id: 'builtin.amb.fire',
    title: 'Campfire / กองไฟ',
    file: 'ambience/fire.ogg',
    tabs: ['builtin.tavern', 'builtin.rest'],
    graph:
      "aevalsrc='if(lt(random(0),0.0007),(random(1)*2-1),0)|if(lt(random(2),0.0007),(random(3)*2-1),0)':s=48000:d=60,highpass=f=1200,lowpass=f=6000,volume=1.6[c];" +
      'anoisesrc=c=brown:a=0.6:d=60:seed=3,lowpass=f=700,aformat=channel_layouts=stereo,volume=1.4[r];[c][r]amix=inputs=2:normalize=0[out0]'
  }
]

const pulse = (f, t0, decay) => `sin(2*PI*${f}*(t-${t0}))*exp(-${decay}*(t-${t0}))*gte(t,${t0})`

const SFX = [
  {
    id: 'builtin.sfx.sword',
    title: 'Sword clash',
    label: { th: 'ดาบกระทบ', en: 'Sword clash' },
    category: 'combat',
    slot: 1,
    graph:
      "aevalsrc='0.3*(sin(2*PI*1870*t)+0.7*sin(2*PI*2713*t)+0.5*sin(2*PI*3920*t)+0.4*sin(2*PI*5470*t))*exp(-7*t)':s=48000:d=1.4[m];" +
      'anoisesrc=c=white:a=0.8:d=0.08,highpass=f=2000[n];[m][n]amix=inputs=2:normalize=0[out0]'
  },
  {
    id: 'builtin.sfx.hit',
    title: 'Heavy hit',
    label: { th: 'ทุบหนัก', en: 'Heavy hit' },
    category: 'combat',
    slot: 2,
    graph:
      "aevalsrc='0.9*sin(2*PI*(55*t+4*(1-exp(-30*t))))*exp(-7*t)':s=48000:d=0.8[m];" +
      'anoisesrc=c=pink:a=0.9:d=0.12,lowpass=f=1800[n];[m][n]amix=inputs=2:normalize=0[out0]'
  },
  {
    id: 'builtin.sfx.horn',
    title: 'War horn',
    label: { th: 'แตรศึก', en: 'War horn' },
    category: 'combat',
    slot: 3,
    graph:
      "aevalsrc='0.25*(sin(2*PI*110*t+0.02*sin(2*PI*5*t)*30)+0.5*sin(4*PI*110*t)+0.33*sin(6*PI*110*t)+0.25*sin(8*PI*110*t))*min(1,t/0.35)*min(1,(3-t)/0.8)':s=48000:d=3,lowpass=f=1800[out0]"
  },
  {
    id: 'builtin.sfx.magic',
    title: 'Magic spell',
    label: { th: 'ร่ายเวท', en: 'Magic spell' },
    category: 'magic',
    slot: 4,
    graph:
      "aevalsrc='0.3*sin(2*PI*(400*t+600*t*t))*exp(-1.2*t)+0.15*sin(2*PI*(1200*t+1800*t*t))*exp(-1.5*t)':s=48000:d=2,aecho=0.8:0.7:120|240:0.4|0.25[out0]"
  },
  {
    id: 'builtin.sfx.mystery',
    title: 'Mystery chime',
    label: { th: 'เสียงลึกลับ', en: 'Mystery chime' },
    category: 'magic',
    slot: 5,
    graph: `aevalsrc='0.25*(${pulse(440, 0, 2)}+${pulse(523.25, 0.15, 2)}+${pulse(659.25, 0.3, 2)}+${pulse(415.3, 0.45, 1.5)})':s=48000:d=3.2,aecho=0.8:0.6:200:0.35[out0]`
  },
  {
    id: 'builtin.sfx.thunder',
    title: 'Thunder',
    label: { th: 'ฟ้าผ่า', en: 'Thunder' },
    category: 'nature',
    slot: 6,
    graph:
      'anoisesrc=c=brown:a=1:d=4.5:seed=17,lowpass=f=420,afade=t=in:d=0.03,afade=t=out:st=0.4:d=4.1,volume=3[r];' +
      'anoisesrc=c=white:a=0.7:d=0.25:seed=4,highpass=f=1500,afade=t=out:d=0.25[c];[r][c]amix=inputs=2:normalize=0[out0]'
  },
  {
    id: 'builtin.sfx.bell',
    title: 'Bell',
    label: { th: 'ระฆัง', en: 'Bell' },
    category: 'town',
    slot: 7,
    graph:
      "aevalsrc='0.45*sin(2*PI*523*t)*exp(-1.4*t)+0.3*sin(2*PI*1046*t)*exp(-2*t)+0.2*sin(2*PI*1569*t)*exp(-3*t)+0.15*sin(2*PI*1307*t)*exp(-2.5*t)':s=48000:d=3.5[out0]"
  },
  {
    id: 'builtin.sfx.coins',
    title: 'Coins',
    label: { th: 'เหรียญ', en: 'Coins' },
    category: 'town',
    slot: 8,
    graph: `aevalsrc='0.3*(${pulse(3100, 0, 22)}+${pulse(3650, 0.07, 22)}+${pulse(2900, 0.15, 22)}+${pulse(3420, 0.26, 22)}+${pulse(3800, 0.33, 25)})':s=48000:d=0.9[out0]`
  },
  {
    id: 'builtin.sfx.heartbeat',
    title: 'Heartbeat',
    label: { th: 'หัวใจเต้น', en: 'Heartbeat' },
    category: 'other',
    slot: 9,
    graph: `aevalsrc='0.9*(${[0, 0.22, 0.9, 1.12, 1.8, 2.02].map((t0) => pulse(52, t0, 16)).join('+')})':s=48000:d=2.6,lowpass=f=300,volume=1.8[out0]`
  }
]

function ffmpeg(args) {
  const result = spawnSync(ffmpegPath, ['-hide_banner', '-y', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}\n${result.stderr.slice(-2000)}`)
  return result.stderr
}

function measure(file) {
  const info = ffmpeg(['-i', file, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'])
  const d = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(info)
  const durationMs = d ? Math.round((Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3])) * 1000) : 0
  const summary = info.slice(info.lastIndexOf('Integrated loudness:'))
  const lufs = Number(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/.exec(summary)?.[1])
  const gainDb = Number.isFinite(lufs) && lufs > -70 ? Math.max(-12, Math.min(12, Math.round((TARGET_LUFS - lufs) * 10) / 10)) : 0
  return { durationMs, gainDb }
}

function synthesize(graph, target) {
  mkdirSync(dirname(target), { recursive: true })
  ffmpeg(['-f', 'lavfi', '-i', graph, '-ac', '2', '-ar', '48000', '-c:a', 'libopus', '-b:a', '96k', target])
}

rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

const tracks = []
const sfxPads = []

for (const item of AMBIENCE) {
  const target = join(outDir, item.file)
  synthesize(item.graph, target)
  tracks.push({ id: item.id, file: item.file, title: item.title, kind: 'ambience', tabs: item.tabs, ...measure(target), ...GENERATED })
  console.log(`ambience ${item.id}`)
}

for (const item of SFX) {
  const file = `sfx/${item.id.split('.').pop()}.ogg`
  const target = join(outDir, file)
  synthesize(item.graph, target)
  tracks.push({ id: item.id, file, title: item.title, kind: 'sfx', tabs: [], ...measure(target), ...GENERATED })
  sfxPads.push({ id: `${item.id}.pad`, trackId: item.id, label: item.label, category: item.category, slot: item.slot })
  console.log(`sfx ${item.id}`)
}

if (existsSync(sourcesFile)) {
  const sources = JSON.parse(readFileSync(sourcesFile, 'utf8'))
  for (const src of sources) {
    if (!ALLOWED_LICENSES.has(src.license)) throw new Error(`${src.id}: license ${src.license} is not allowed in the pack`)
    if (!src.author || !src.sourceUrl?.startsWith('https://')) throw new Error(`${src.id}: author and https sourceUrl are required`)
    const file = `${src.kind}/${src.id.split('.').pop()}.ogg`
    const target = join(outDir, file)
    mkdirSync(dirname(target), { recursive: true })
    ffmpeg([
      '-i',
      join(sourcesDir, src.src),
      '-map',
      '0:a:0',
      '-vn',
      '-af',
      `loudnorm=I=${TARGET_LUFS}:TP=-1.5:LRA=11`,
      '-ac',
      '2',
      '-ar',
      '48000',
      '-c:a',
      'libopus',
      '-b:a',
      '128k',
      target
    ])
    tracks.push({
      id: src.id,
      file,
      title: src.title,
      kind: src.kind,
      tabs: src.tabs ?? [],
      ...measure(target),
      license: src.license,
      author: src.author,
      sourceUrl: src.sourceUrl
    })
    console.log(`curated ${src.id}`)
  }
}

const manifest = {
  version: PACK_VERSION,
  tabs: TABS.map(({ id, name, icon, color, ambience }) => ({ id, name, icon, color, mode: 'shuffle', ambience })),
  tracks,
  sfxPads
}
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2))

const credits = tracks.map((t) => `- ${t.title}: ${t.author}, ${t.license}, ${t.sourceUrl}`).join('\n')
writeFileSync(join(outDir, 'CREDITS.md'), `# Default pack credits\n\n${credits}\n`)
console.log(`manifest written: ${tracks.length} tracks, ${sfxPads.length} pads`)
