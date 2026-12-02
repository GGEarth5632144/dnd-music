import { describe, expect, it } from 'vitest'
import { normalize, suggest, type SuggestInput } from '../src/main/library/autotag'

const TABS = [
  'town',
  'shop',
  'tavern',
  'guild',
  'travel',
  'dungeon',
  'combat',
  'boss',
  'mystery',
  'rest'
].map((key) => ({ id: `builtin.${key}`, name: { th: key, en: key.charAt(0).toUpperCase() + key.slice(1) } }))

function run(relPath: string, extra: Partial<SuggestInput> = {}) {
  return suggest({
    relPath,
    rootName: 'DM Music',
    durationMs: 180_000,
    meta: {},
    tabs: [...TABS, { id: 'user-1', name: 'Shadowfell' }],
    language: 'th',
    fallback: { type: 'none' },
    ...extra
  })
}

describe('normalize', () => {
  it('splits camelCase and separators', () => {
    expect(normalize('BattleTheme_02-Final(v2)')).toBe('battle theme 02 final v2')
  })
})

describe('suggest', () => {
  it('uses the folder name to pick the tab', () => {
    const s = run('Battle/track01.mp3')
    expect(s.tab).toEqual({ type: 'existing', tabId: 'builtin.combat' })
    expect(s.kind).toBe('music')
    expect(s.tags).toContain('action')
    expect(s.reason).toContain('Battle')
  })

  it('reads keywords from the file name', () => {
    expect(run('misc/Cozy Tavern Lute.mp3').tab).toEqual({ type: 'existing', tabId: 'builtin.tavern' })
    expect(run('misc/dungeon_crawl_02.ogg').tab).toEqual({ type: 'existing', tabId: 'builtin.dungeon' })
  })

  it('prefers the boss tab for an epic boss battle', () => {
    expect(run('Epic Boss Battle.mp3').tab).toEqual({ type: 'existing', tabId: 'builtin.boss' })
  })

  it('understands Thai folder names', () => {
    expect(run('เพลงต่อสู้/a.mp3').tab).toEqual({ type: 'existing', tabId: 'builtin.combat' })
    expect(run('โรงเตี๊ยม/b.mp3').tab).toEqual({ type: 'existing', tabId: 'builtin.tavern' })
  })

  it('matches a folder named like an existing user tab', () => {
    expect(run('Shadowfell/c.mp3').tab).toEqual({ type: 'existing', tabId: 'user-1' })
  })

  it('creates a new tab from an unknown folder', () => {
    expect(run('Session 12 Specials/d.mp3').tab).toEqual({ type: 'new', name: 'Session 12 Specials' })
  })

  it('uses the picked folder for flat folders', () => {
    expect(run('e.mp3', { rootName: 'Horror Night' }).tab).toEqual({ type: 'existing', tabId: 'builtin.mystery' })
    expect(run('e.mp3', { rootName: 'Random Stuff' }).tab).toEqual({ type: 'new', name: 'Random Stuff' })
  })

  it('treats short files and sfx folders as sound effects without a tab', () => {
    const short = run('Combat/sword.wav', { durationMs: 1200 })
    expect(short.kind).toBe('sfx')
    expect(short.tab).toEqual({ type: 'none' })
    expect(run('SFX/door creak.mp3', { durationMs: 60_000 }).kind).toBe('sfx')
  })

  it('detects ambience by keywords and nature folder names', () => {
    expect(run('Tavern Ambience/crowd.mp3', { durationMs: 600_000 }).kind).toBe('ambience')
    expect(run('Rain/heavy.ogg', { durationMs: 60_000 }).kind).toBe('ambience')
    // Long soundscapes in a nature-named folder are music, not loops.
    expect(run('Rivers & water/Lighthouse.mp3', { durationMs: 600_000 }).kind).toBe('music')
    // A song title with a nature word is still music.
    expect(run('Music/Rains Will Fall.mp3').kind).toBe('music')
  })

  it('uses embedded title and genre', () => {
    const s = run('01.mp3', { rootName: null, meta: { title: 'Merry Feast', genre: 'Celtic' } })
    expect(s.title).toBe('Merry Feast')
    expect(s.tab).toEqual({ type: 'existing', tabId: 'builtin.tavern' })
    expect(s.tags).toEqual(expect.arrayContaining(['happy', 'medieval', 'celtic']))
  })

  it('keeps loose files dropped on a tab in that tab', () => {
    const s = run('battle.mp3', { rootName: null, fallback: { type: 'existing', tabId: 'builtin.tavern' } })
    expect(s.tab).toEqual({ type: 'existing', tabId: 'builtin.tavern' })
  })

  it('cleans track numbers and underscores from titles', () => {
    expect(run('Effects/1 Combat/01 Sword Slash.ogg', { durationMs: 1000 }).title).toBe('Sword Slash')
    expect(run('Area Music/Alchemist_s Lab.mp3').title).toBe("Alchemist's Lab")
  })

  it('suggests an SFX board category', () => {
    expect(run('Effects/2 Magic/10 Fireball.ogg', { durationMs: 1500 }).sfxCategory).toBe('magic')
    expect(run('Effects/3 Monsters/12 Monster Roar.ogg', { durationMs: 1500 }).sfxCategory).toBe('combat')
    expect(run('Effects/5 Loot/30 Coins.ogg', { durationMs: 1500 }).sfxCategory).toBe('town')
  })

  it('puts ambience loops into a fitting tab', () => {
    expect(run('Ambience/Dark Ambience 3.wav', { durationMs: 60_000 }).tab).toEqual({ type: 'existing', tabId: 'builtin.mystery' })
    expect(run('Ambience/Night Crickets.mp3', { durationMs: 60_000 }).tab).toEqual({ type: 'existing', tabId: 'builtin.rest' })
  })

  it('stores mood tags in English whatever the app language', () => {
    expect(run('Battle/x.mp3', { language: 'th' }).tags).toContain('action')
    expect(run('Battle/x.mp3', { language: 'en' }).tags).toContain('action')
  })
})
