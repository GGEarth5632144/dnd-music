import { basename, dirname, extname } from 'node:path'
import { resolveText, type Language, type LocalizedText, type ScanItem, type SfxCategory, type TabTarget, type TrackKind } from '@shared/types'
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
  { tabId: 'builtin.boss', rule: { en: ['boss', 'final', 'showdown', 'climax', 'dragon*', 'titan', 'wyrm', 'lair', 'giant*', 'vampyr', 'vampire*', 'lich', 'demon*', 'lord of bones'], th: ['บอส', 'มังกร'] }, moods: ['epic'] },
  {
    tabId: 'builtin.combat',
    rule: { en: ['battle*', 'combat', 'fight*', 'fighter*', 'war', 'skirmish', 'attack*', 'encounter*', 'clash', 'ambush', 'duel', 'action', 'raid', 'pursuit', 'chase', 'amazons'], th: ['ต่อสู้', 'สู้', 'สงคราม', 'รบ'] },
    moods: ['action']
  },
  {
    tabId: 'builtin.dungeon',
    rule: { en: ['dungeon*', 'cave*', 'cavern*', 'crypt*', 'tomb*', 'catacomb*', 'underground', 'ruin*', 'sewer*', 'labyrinth', 'mine*', 'necropolis', 'chamber', 'pharaoh*', 'barrow', 'everdeep', 'deep'], th: ['ดันเจี้ยน', 'ถ้ำ', 'สุสาน', 'ใต้ดิน'] },
    moods: ['dark']
  },
  {
    tabId: 'builtin.mystery',
    rule: { en: ['mystery', 'mysterious', 'horror', 'creepy', 'spooky', 'eerie', 'haunt*', 'ghost*', 'suspense*', 'curse*', 'ritual', 'occult', 'investigat*', 'graveyard', 'darkmoor', 'defiled', 'chapel', 'watcher', 'beast', 'feywild', 'yokai', 'yōkai', 'bog'], th: ['ลึกลับ', 'สยอง', 'ผี', 'น่ากลัว'] },
    moods: ['mysterious']
  },
  {
    tabId: 'builtin.tavern',
    rule: { en: ['tavern*', 'inn', 'inns', 'pub', 'pubs', 'bar', 'drink*', 'feast*', 'bard*', 'jig', 'reel', 'ale', 'mead', 'hearth', 'slaughtered ox', 'tea house', 'lodge', 'celebration'], th: ['โรงเตี๊ยม', 'ร้านเหล้า', 'บาร์', 'งานเลี้ยง'] },
    moods: ['happy', 'medieval']
  },
  { tabId: 'builtin.guild', rule: { en: ['guild*', 'guildhall', 'adventurer*', 'headquarter*', 'blacksmith*', 'forge', 'foundry', 'training', 'workshop', 'collegium', 'athenaeum', 'library', 'counting house', 'council'], th: ['กิลด์', 'สมาคม', 'ตีเหล็ก'] }, moods: ['medieval'] },
  { tabId: 'builtin.shop', rule: { en: ['shop*', 'shoppe', 'store*', 'merchant*', 'market*', 'bazaar', 'trade*', 'trader*', 'vendor*', 'supply', 'alchemist*'], th: ['ร้านค้า', 'ตลาด', 'พ่อค้า'] }, moods: ['happy'] },
  {
    tabId: 'builtin.town',
    rule: { en: ['town*', 'city', 'cities', 'village*', 'castle*', 'court', 'kingdom*', 'palace', 'capital', 'square', 'fair', 'festival', 'royal', 'throne', 'farm*', 'mill*', 'harbor', 'harbour', 'port', 'waterkeep', 'goodhaven', 'cathedral', 'temple*'], th: ['เมือง', 'หมู่บ้าน', 'ปราสาท', 'วัง'] },
    moods: ['medieval']
  },
  {
    tabId: 'builtin.travel',
    rule: { en: ['travel*', 'journey*', 'road*', 'forest*', 'floor*', 'wood', 'woods', 'adventur*', 'explor*', 'overworld', 'field*', 'plain*', 'mountain*', 'sea', 'ocean', 'sail*', 'wild*', 'quest*', 'trail', 'voyage', 'beyond', 'highlands', 'desert', 'cove', 'pirate*', 'river*', 'water', 'lighthouse', 'frozen', 'winter', 'promontory', 'beacons', 'wagon'], th: ['เดินทาง', 'ป่า', 'ผจญภัย', 'ภูเขา', 'ทะเล'] },
    moods: ['epic']
  },
  {
    tabId: 'builtin.rest',
    rule: { en: ['rest', 'resting', 'camp*', 'campfire', 'sleep*', 'calm', 'peace*', 'relax*', 'lullaby', 'night', 'cozy', 'cosy', 'bivouac', 'tranquility', 'quiet', 'garden', 'between adventures', 'monsoon'], th: ['พักผ่อน', 'แคมป์', 'กองไฟ', 'นอน', 'สงบ'] },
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

/**
 * Mood tags are always stored in English (the app's main language), whatever language the app shows.
 * Versions before 2.2 stored them in Thai when the app was in Thai; this maps those back (see migrateLibrary).
 */
export const THAI_MOOD_TAGS: Record<string, MoodKey> = {
  มหากาพย์: 'epic',
  สงบ: 'calm',
  มืด: 'dark',
  สนุก: 'happy',
  แอคชั่น: 'action',
  เศร้า: 'sad',
  ลึกลับ: 'mysterious',
  ยุคกลาง: 'medieval'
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
const AMBIENCE_FOLDER_MAX_MS = 3 * 60_000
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

/** "01 Sword Slash" -> "Sword Slash", "Alchemist_s Lab" -> "Alchemist's Lab". */
export function cleanTitle(raw: string): string {
  return raw
    .replace(/_s\b/g, "'s")
    .replace(/[_]+/g, ' ')
    .replace(/^\s*\d{1,3}\s*[-.)]?\s+(?=\S)/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** File names like "01", "track 07" or "audio_3" say nothing; real files often have better embedded titles then. */
const MEANINGLESS_NAME = /^(track|audio|untitled|sound|file|new recording)?\s*\d*$/i
/** Embedded titles that are tool junk rather than a name ("Tempo: 120.0", "Track 1"). */
const JUNK_TITLE = /(^\s*(tempo|bpm|track|untitled|audio))|:\s*\d/i

/**
 * The file name is what the DM sees in their folder, so it is the title unless it is meaningless
 * (then a sensible embedded title is used).
 */
export function titleFor(relPath: string, meta: AudioMeta): string {
  const fromName = cleanTitle(basename(relPath, extname(relPath)))
  const fromMeta = meta.title && !JUNK_TITLE.test(meta.title) ? cleanTitle(meta.title) : ''
  const title = MEANINGLESS_NAME.test(fromName) && fromMeta ? fromMeta : fromName || fromMeta
  return (title || 'Untitled').slice(0, 200)
}

const SFX_CATEGORY_RULES: [SfxCategory, Rule][] = [
  ['magic', { en: ['magic*', 'spell*', 'fire*', 'flame*', 'arcane', 'heal*', 'curse', 'portal', 'teleport*', 'enchant*'], th: ['เวทมนตร์', 'เวท'] }],
  ['combat', { en: ['combat', 'sword*', 'blade*', 'dagger*', 'axe', 'arrow*', 'bow', 'shield', 'hit*', 'slash*', 'clash', 'chain*', 'punch*', 'monster*', 'roar*', 'growl*', 'creature*', 'troll*', 'scream*', 'grunt*', 'hurt', 'dies', 'death', 'slime'], th: ['ต่อสู้', 'ดาบ', 'สัตว์ประหลาด'] }],
  ['nature', { en: ['nature', 'wind', 'thunder*', 'storm*', 'rain', 'water', 'splash*', 'wolf', 'howl*', 'bird*', 'animal*', 'cave in', 'rock*', 'stone'], th: ['ธรรมชาติ', 'ฟ้าร้อง'] }],
  ['town', { en: ['world', 'door*', 'lock*', 'key*', 'footstep*', 'book*', 'page*', 'coin*', 'loot', 'gem*', 'item*', 'pickup', 'pouch', 'bell*', 'cloth*', 'chest'], th: ['ประตู', 'เหรียญ', 'เมือง'] }]
]

function sfxCategory(evidence: Evidence[]): SfxCategory {
  let best: { category: SfxCategory; score: number } | null = null
  for (const [category, rule] of SFX_CATEGORY_RULES) {
    const score = evidence.reduce((sum, e) => sum + (matches(e.text, rule) ? e.weight : 0), 0)
    if (score > 0 && (!best || score > best.score)) best = { category, score }
  }
  return best?.category ?? 'other'
}

const AMBIENCE_TAB_HINTS: [string, Rule][] = [
  ['builtin.tavern', { en: ['tavern*', 'crowd*', 'pub', 'inn', 'chatter', 'people'], th: ['โรงเตี๊ยม'] }],
  ['builtin.dungeon', { en: ['dungeon*', 'cave*', 'drip*', 'crypt*'], th: ['ถ้ำ'] }],
  ['builtin.mystery', { en: ['dark*', 'spooky', 'eerie', 'horror', 'ghost*'], th: ['มืด'] }],
  ['builtin.rest', { en: ['campfire', 'fire*', 'fireplace', 'cricket*', 'night'], th: ['กองไฟ'] }],
  ['builtin.travel', { en: ['rain*', 'wind*', 'storm*', 'forest*', 'bird*', 'morning', 'outdoor*', 'river*', 'sea', 'ocean', 'wave*', 'water'], th: ['ฝน', 'ลม', 'ป่า'] }]
]

function ambienceTab(evidence: Evidence[], tabs: { id: string }[]): { tabId: string; label: string } | null {
  for (const [tabId, rule] of AMBIENCE_TAB_HINTS) {
    if (!tabs.some((t) => t.id === tabId)) continue
    const hit = evidence.find((e) => matches(e.text, rule))
    if (hit) return { tabId, label: hit.label }
  }
  return null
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
    // An embedded title that just repeats the file name adds nothing (and must not count twice).
    ...(input.meta.title && normalize(input.meta.title) !== normalize(fileStem)
      ? [{ label: th ? 'ชื่อเพลงในไฟล์' : 'embedded title', text: normalize(input.meta.title), weight: 3 }]
      : []),
    ...(input.meta.album ? [{ label: th ? `อัลบั้ม "${input.meta.album}"` : `album "${input.meta.album}"`, text: normalize(input.meta.album), weight: 1 }] : []),
    ...(input.meta.genre ? [{ label: `genre "${input.meta.genre}"`, text: normalize(input.meta.genre), weight: 1 }] : [])
  ]

  // ---- kind ----
  let kind: TrackKind = 'music'
  let kindReason = ''
  // Evidence is ordered folder > file name > embedded tags, so the first explicit word wins:
  // a file in "Ambience/" stays ambience even if its album tag says "Sound Effects".
  const explicit = evidence.find((e) => matches(e.text, SFX_RULE) || matches(e.text, AMBIENCE_RULE))
  const sfxHit = explicit && matches(explicit.text, SFX_RULE) && !matches(explicit.text, AMBIENCE_RULE) ? explicit : undefined
  const ambienceHit =
    evidence.find((e) => matches(e.text, AMBIENCE_RULE)) ??
    (input.durationMs > 0 && input.durationMs < AMBIENCE_FOLDER_MAX_MS
      ? folders.map((f) => ({ label: th ? `โฟลเดอร์ "${f}"` : `folder "${f}"`, text: normalize(f) })).find((e) => matches(e.text, AMBIENCE_FOLDER_RULE))
      : undefined)
  // Explicit words beat length: a 10-second loop inside an "Ambience" folder is still ambience.
  const strongAmbience = explicit && matches(explicit.text, AMBIENCE_RULE) ? explicit : undefined
  if (sfxHit) {
    kind = 'sfx'
    kindReason = sfxHit.label
  } else if (strongAmbience) {
    kind = 'ambience'
    kindReason = strongAmbience.label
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
      // A sub-folder the DM named after a scene ("Boss fight", "Tavern & town") decides the tab;
      // other evidence only breaks ties between the scenes that folder names.
      const nearestText = nearestFolder ? normalize(nearestFolder) : ''
      const folderScenes = TAB_RULES.filter(({ tabId, rule }) => input.tabs.some((t) => t.id === tabId) && matches(nearestText, rule))
      const candidates = folderScenes.length > 0 ? folderScenes : TAB_RULES
      let best: { tabId: string; score: number; label: string; moods: MoodKey[] } | null = null
      for (const { tabId, rule, moods } of candidates) {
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
      } else if (kind === 'ambience' && ambienceTab(evidence, input.tabs)) {
        const hint = ambienceTab(evidence, input.tabs)!
        tab = { type: 'existing', tabId: hint.tabId }
        tabReason = hint.label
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
  const tags: string[] = [...moodKeys]
  const genre = input.meta.genre?.trim()
  if (genre && !GENERIC_GENRES.has(genre.toLowerCase()) && genre.length <= 30) tags.push(genre.toLowerCase())

  const reason = [tabReason, kindReason].filter(Boolean).join(' · ')
  return {
    title: titleFor(input.relPath, input.meta),
    kind,
    sfxCategory: kind === 'sfx' ? sfxCategory(evidence) : 'other',
    tab,
    tags: [...new Set(tags)].slice(0, MAX_TAGS),
    reason
  }
}
