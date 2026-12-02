import { basename, dirname, extname } from 'node:path'
import { resolveText, type Language, type LocalizedText, type ScanItem, type TabTarget, type TrackKind } from '@shared/types'
import type { AudioMeta } from '../ffmpeg'

/**
 * Guesses tab, kind and mood tags for an imported file from its folder names, file name,
 * embedded tags (title/album/genre) and length. Every guess is only a suggestion: the review popup
 * shows it and the DM can change anything before importing.
 */

interface Rule {
  /** English words (whole-word match, a trailing * allows any ending). */
  en: string[]
  /** Thai words (substring match, Thai has no spaces between words). */
  th: string[]
}

/** Built-in tabs in tie-break order: the more specific scene wins (a "boss battle" is a boss track). */
const TAB_RULES: { tabId: string; rule: Rule; moods: MoodKey[] }[] = [
  { tabId: 'builtin.boss', rule: { en: ['boss', 'final', 'showdown', 'climax', 'dragon*', 'titan'], th: ['บอส', 'มังกร'] }, moods: ['epic'] },
  {
    tabId: 'builtin.combat',
    rule: { en: ['battle*', 'combat', 'fight*', 'war', 'skirmish', 'attack*', 'encounter*', 'clash', 'ambush', 'duel', 'action'], th: ['ต่อสู้', 'สู้', 'สงคราม', 'รบ'] },
    moods: ['action']
  },
  {
    tabId: 'builtin.dungeon',
    rule: { en: ['dungeon*', 'cave*', 'cavern*', 'crypt*', 'tomb*', 'catacomb*', 'underground', 'ruin*', 'sewer*', 'labyrinth', 'mine*'], th: ['ดันเจี้ยน', 'ถ้ำ', 'สุสาน', 'ใต้ดิน'] },
    moods: ['dark']
  },
  {
    tabId: 'builtin.mystery',
    rule: { en: ['mystery', 'mysterious', 'horror', 'creepy', 'spooky', 'eerie', 'haunt*', 'ghost*', 'suspense*', 'curse*', 'ritual', 'occult', 'investigat*'], th: ['ลึกลับ', 'สยอง', 'ผี', 'น่ากลัว'] },
    moods: ['mysterious']
  },
  {
    tabId: 'builtin.tavern',
    rule: { en: ['tavern*', 'inn', 'inns', 'pub', 'pubs', 'bar', 'drink*', 'feast*', 'bard*', 'jig', 'reel', 'ale', 'mead'], th: ['โรงเตี๊ยม', 'ร้านเหล้า', 'บาร์', 'งานเลี้ยง'] },
    moods: ['happy', 'medieval']
  },
  { tabId: 'builtin.guild', rule: { en: ['guild*', 'guildhall', 'adventurer*', 'headquarter*', 'blacksmith*', 'forge*'], th: ['กิลด์', 'สมาคม', 'ตีเหล็ก'] }, moods: ['medieval'] },
  { tabId: 'builtin.shop', rule: { en: ['shop*', 'store*', 'merchant*', 'market*', 'bazaar', 'trade*', 'trader*', 'vendor*'], th: ['ร้านค้า', 'ตลาด', 'พ่อค้า'] }, moods: ['happy'] },
  {
    tabId: 'builtin.town',
    rule: { en: ['town*', 'city', 'cities', 'village*', 'castle*', 'court', 'kingdom*', 'palace', 'capital', 'square'], th: ['เมือง', 'หมู่บ้าน', 'ปราสาท', 'วัง'] },
    moods: ['medieval']
  },
  {
    tabId: 'builtin.travel',
    rule: { en: ['travel*', 'journey*', 'road*', 'forest*', 'wood', 'woods', 'adventur*', 'explor*', 'overworld', 'field*', 'plain*', 'mountain*', 'sea', 'ocean', 'sail*', 'wild*', 'quest*'], th: ['เดินทาง', 'ป่า', 'ผจญภัย', 'ภูเขา', 'ทะเล'] },
    moods: ['epic']
  },
  {
    tabId: 'builtin.rest',
    rule: { en: ['rest', 'resting', 'camp*', 'campfire', 'sleep*', 'calm', 'peace*', 'relax*', 'lullaby', 'night', 'cozy', 'cosy'], th: ['พักผ่อน', 'แคมป์', 'กองไฟ', 'นอน', 'สงบ'] },
    moods: ['calm']
  }
]

type MoodKey = 'epic' | 'calm' | 'dark' | 'happy' | 'action' | 'sad' | 'mysterious' | 'medieval'

const MOOD_RULES: Record<MoodKey, Rule> = {
  epic: { en: ['epic', 'heroic', 'hero*', 'glory', 'triumph*', 'orchestra*', 'majestic'], th: ['มหากาพย์', 'ฮีโร่', 'ยิ่งใหญ่'] },
  calm: { en: ['calm', 'gentle', 'peace*', 'relax*', 'soft', 'serene', 'quiet', 'ambient'], th: ['สงบ', 'ผ่อนคลาย', 'เบา'] },
  dark: { en: ['dark*', 'evil', 'grim', 'doom*', 'shadow*', 'sinister', 'ominous'], th: ['มืด', 'ชั่วร้าย'] },
  happy: { en: ['happy', 'cheer*', 'merry', 'jolly', 'festive', 'fun', 'upbeat', 'bright', 'celebrat*'], th: ['สนุก', 'ร่าเริง', 'ฉลอง'] },
  action: { en: ['action', 'intense', 'chase', 'fast', 'driving', 'battle*', 'fight*'], th: ['แอคชั่น', 'ตื่นเต้น', 'เร้าใจ'] },
  sad: { en: ['sad', 'sorrow*', 'melanchol*', 'tragic', 'grief', 'lament', 'funeral'], th: ['เศร้า', 'โศก'] },
  mysterious: { en: ['myster*', 'magic*', 'mystic*', 'enchant*', 'arcane', 'eerie'], th: ['ลึกลับ', 'เวทมนตร์'] },
  medieval: { en: ['medieval', 'renaissance', 'celtic', 'irish', 'folk', 'lute', 'bard*', 'minstrel*', 'harp*'], th: ['ยุคกลาง', 'เคลติก'] }
}

const MOOD_LABELS: Record<MoodKey, Record<Language, string>> = {
  epic: { th: 'มหากาพย์', en: 'epic' },
  calm: { th: 'สงบ', en: 'calm' },
  dark: { th: 'มืด', en: 'dark' },
  happy: { th: 'สนุก', en: 'happy' },
  action: { th: 'แอคชั่น', en: 'action' },
  sad: { th: 'เศร้า', en: 'sad' },
  mysterious: { th: 'ลึกลับ', en: 'mysterious' },
  medieval: { th: 'ยุคกลาง', en: 'medieval' }
}

const SFX_RULE: Rule = {
  en: ['sfx', 'sound effect*', 'effect*', 'hit', 'hits', 'impact*', 'swing*', 'whoosh*', 'explosion*', 'spell*', 'stinger*', 'sting', 'one shot', 'oneshot'],
  th: ['เอฟเฟกต์', 'เสียงประกอบ']
}
const AMBIENCE_RULE: Rule = {
  en: ['ambience', 'ambiences', 'ambient', 'ambiance', 'atmosphere', 'atmos', 'soundscape*', 'background noise', 'room tone', 'nature sound*'],
  th: ['บรรยากาศ', 'เสียงธรรมชาติ']
}
/** Nature words only mark ambience when they name a folder ("Rain/"), since song titles use them too. */
const AMBIENCE_FOLDER_RULE: Rule = {
  en: ['rain', 'wind', 'crowd*', 'fire', 'birds', 'water', 'river', 'ocean', 'thunder*', 'storm*', 'crickets', 'waves'],
  th: ['ฝน', 'ลม', 'ฟ้าร้อง', 'น้ำ']
}

const SFX_MAX_MS = 15_000
const MAX_TAGS = 5
const GENERIC_GENRES = new Set(['other', 'unknown', 'misc', 'genre', 'none', 'soundtrack', 'blues'])

/** Splits camelCase and separators so "BattleTheme_02" becomes "battle theme 02". */
export function normalize(text: string): string {
  return text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[_\-.()[\]{}+,&'"!?#:;/\\|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function matches(text: string, rule: Rule): string | null {
  if (!text) return null
  for (const word of rule.th) if (text.includes(word)) return word
  for (const word of rule.en) {
    const stem = word.endsWith('*') ? word.slice(0, -1) : word
    const pattern = new RegExp(`(^|[^a-z])${stem.replace(/ /g, '\\s')}${word.endsWith('*') ? '[a-z]*' : ''}($|[^a-z])`)
    if (pattern.test(text)) return stem
  }
  return null
}

export interface SuggestInput {
  relPath: string
  /** Name of the folder the user picked; used as the tab name when nothing else matches. */
  rootName: string | null
  durationMs: number
  meta: AudioMeta
  tabs: { id: string; name: LocalizedText }[]
  language: Language
  /** Tab to use when nothing matches and no folder name is available (e.g. files dropped on a tab). */
  fallback: TabTarget
}

interface Evidence {
  label: string
  text: string
  weight: number
}

export function titleFor(relPath: string, meta: AudioMeta): string {
  if (meta.title) return meta.title
  const name = basename(relPath, extname(relPath)).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim()
  return (name || 'Untitled').slice(0, 200)
}

export function suggest(input: SuggestInput): ScanItem['suggestion'] {
  const th = input.language === 'th'
  const folders = dirname(input.relPath)
    .split(/[\\/]/)
    .filter((part) => part && part !== '.')
  const nearestFolder = folders[folders.length - 1] ?? null
  const fileStem = basename(input.relPath, extname(input.relPath))

  // Nearest folder counts most, then the file name and embedded title/album, then genre.
  const evidence: Evidence[] = [
    ...folders
      .slice()
      .reverse()
      .map((folder, i) => ({ label: th ? `โฟลเดอร์ "${folder}"` : `folder "${folder}"`, text: normalize(folder), weight: i === 0 ? 4 : 2 })),
    // The picked folder itself matters most when its files are not in sub-folders.
    ...(input.rootName
      ? [{ label: th ? `โฟลเดอร์ "${input.rootName}"` : `folder "${input.rootName}"`, text: normalize(input.rootName), weight: folders.length === 0 ? 3 : 1 }]
      : []),
    { label: th ? 'ชื่อไฟล์' : 'file name', text: normalize(fileStem), weight: 3 },
    ...(input.meta.title ? [{ label: th ? 'ชื่อเพลงในไฟล์' : 'embedded title', text: normalize(input.meta.title), weight: 3 }] : []),
    ...(input.meta.album ? [{ label: th ? `อัลบั้ม "${input.meta.album}"` : `album "${input.meta.album}"`, text: normalize(input.meta.album), weight: 1 }] : []),
    ...(input.meta.genre ? [{ label: `genre "${input.meta.genre}"`, text: normalize(input.meta.genre), weight: 1 }] : [])
  ]

  // ---- kind ----
  let kind: TrackKind = 'music'
  let kindReason = ''
  const sfxHit = evidence.find((e) => matches(e.text, SFX_RULE))
  const ambienceHit =
    evidence.find((e) => matches(e.text, AMBIENCE_RULE)) ??
    folders.map((f) => ({ label: th ? `โฟลเดอร์ "${f}"` : `folder "${f}"`, text: normalize(f) })).find((e) => matches(e.text, AMBIENCE_FOLDER_RULE))
  if (sfxHit) {
    kind = 'sfx'
    kindReason = sfxHit.label
  } else if (input.durationMs > 0 && input.durationMs < SFX_MAX_MS) {
    kind = 'sfx'
    kindReason = th ? `ยาวแค่ ${Math.max(1, Math.round(input.durationMs / 1000))} วินาที` : `only ${Math.max(1, Math.round(input.durationMs / 1000))} s long`
  } else if (ambienceHit) {
    kind = 'ambience'
    kindReason = ambienceHit.label
  }

  // ---- tab ----
  let tab: TabTarget = input.fallback
  let tabReason = ''
  let tabMoods: MoodKey[] = []
  if (kind !== 'sfx') {
    // A folder named exactly like an existing tab (e.g. a tab the DM created) wins outright.
    const byName = folders
      .slice()
      .reverse()
      .map((folder) => {
        const wanted = folder.trim().toLowerCase()
        const found = input.tabs.find(
          (t) =>
            resolveText(t.name, 'th').toLowerCase() === wanted || resolveText(t.name, 'en').toLowerCase() === wanted
        )
        return found ? { tabId: found.id, folder } : null
      })
      .find((x) => x !== null)
    const droppedOnTab = input.fallback.type === 'existing' && folders.length === 0 && !input.rootName
    if (droppedOnTab) {
      // Loose files dropped while a tab is open go into that tab.
      tab = input.fallback
      tabReason = th ? 'tab ที่เปิดอยู่' : 'the open tab'
    } else if (byName) {
      tab = { type: 'existing', tabId: byName.tabId }
      tabReason = th ? `โฟลเดอร์ "${byName.folder}"` : `folder "${byName.folder}"`
    } else {
      let best: { tabId: string; score: number; label: string; moods: MoodKey[] } | null = null
      for (const { tabId, rule, moods } of TAB_RULES) {
        if (!input.tabs.some((t) => t.id === tabId)) continue
        let score = 0
        let label = ''
        for (const e of evidence) {
          if (matches(e.text, rule)) {
            score += e.weight
            if (!label) label = e.label
          }
        }
        if (score > 0 && (!best || score > best.score)) best = { tabId, score, label, moods }
      }
      if (best && best.score >= 2) {
        tab = { type: 'existing', tabId: best.tabId }
        tabReason = best.label
        tabMoods = best.moods
      } else if (nearestFolder) {
        tab = { type: 'new', name: nearestFolder.slice(0, 60) }
        tabReason = th ? `ตั้งชื่อ tab ตามโฟลเดอร์ "${nearestFolder}"` : `new tab from folder "${nearestFolder}"`
      } else if (input.rootName && input.fallback.type === 'none') {
        tab = { type: 'new', name: input.rootName.slice(0, 60) }
        tabReason = th ? `ตั้งชื่อ tab ตามโฟลเดอร์ "${input.rootName}"` : `new tab from folder "${input.rootName}"`
      }
    }
  } else {
    tab = { type: 'none' }
  }

  // ---- tags ----
  const moodKeys = new Set<MoodKey>(tabMoods)
  for (const [mood, rule] of Object.entries(MOOD_RULES) as [MoodKey, Rule][]) {
    if (evidence.some((e) => matches(e.text, rule))) moodKeys.add(mood)
  }
  const tags = [...moodKeys].map((m) => MOOD_LABELS[m][input.language])
  const genre = input.meta.genre?.trim()
  if (genre && !GENERIC_GENRES.has(genre.toLowerCase()) && genre.length <= 30) tags.push(genre.toLowerCase())

  const reason = [tabReason, kindReason].filter(Boolean).join(' · ')
  return {
    title: titleFor(input.relPath, input.meta),
    kind,
    tab,
    tags: [...new Set(tags)].slice(0, MAX_TAGS),
    reason
  }
}
