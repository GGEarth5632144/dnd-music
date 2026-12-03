import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ globalShortcut: { register: vi.fn(() => true), unregisterAll: vi.fn() } }))
vi.mock('../src/main/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  redact: (s: string) => s
}))

import { Layer, MixCore } from '../src/main/audio/mix-core'
import { hotkeyBindings, type HotkeyActions } from '../src/main/hotkeys'
import { acceleratorKeys, toAccelerator } from '../src/renderer/src/lib/format'
import { AcceleratorSchema, HotkeysSchema, SettingsSchema } from '../src/shared/types'
import { ConstantSource, FULL_VOLUME, sampleAt } from './helpers'

describe('SFX ducking', () => {
  const run = (core: MixCore, frames: number): number => {
    let last = 0
    for (let i = 0; i < frames; i++) last = sampleAt(core.mixFrame(), 100)
    return last
  }

  it('lowers music and ambience while an effect plays, then recovers', () => {
    const core = new MixCore(FULL_VOLUME)
    core.setDuck(-12)
    core.add(new Layer('m', 'music', new ConstantSource(0.5), 1, 0))
    expect(run(core, 3)).toBeCloseTo(0.5, 2)

    // A silent effect still counts as "playing", so only the ducking shows up in the output.
    core.add(new Layer('fx', 'sfx', new ConstantSource(0, 20), 1, 0))
    expect(run(core, 10)).toBeCloseTo(0.5 * 10 ** (-12 / 20), 2)

    // Release is slow (no pumping), but the music is back at full level well within a second.
    run(core, 12)
    expect(run(core, 50)).toBeCloseTo(0.5, 2)
  })

  it('does nothing when ducking is off', () => {
    const core = new MixCore(FULL_VOLUME)
    core.setDuck(0)
    core.add(new Layer('m', 'music', new ConstantSource(0.5), 1, 0))
    core.add(new Layer('fx', 'sfx', new ConstantSource(0, 20), 1, 0))
    expect(run(core, 10)).toBeCloseTo(0.5, 2)
  })

  it('never ducks the effects themselves', () => {
    const core = new MixCore(FULL_VOLUME)
    core.setDuck(-24)
    core.add(new Layer('fx', 'sfx', new ConstantSource(0.4), 1, 0))
    expect(run(core, 10)).toBeCloseTo(0.4, 2)
  })
})

describe('global hotkeys', () => {
  const actions = (): HotkeyActions => ({ pause: vi.fn(), panic: vi.fn(), next: vi.fn(), stop: vi.fn(), sfx: vi.fn(), scene: vi.fn() })

  it('binds the defaults plus nine SFX slots, skipping empty actions', () => {
    const bindings = hotkeyBindings(HotkeysSchema.parse({}), actions())
    const keys = bindings.map(([k]) => k)
    expect(keys).toContain('CommandOrControl+Alt+0')
    expect(keys).toContain('CommandOrControl+Alt+P')
    expect(keys).toContain('CommandOrControl+Alt+9')
    // "stop" has no default key, so nothing is registered for it.
    expect(keys).toHaveLength(3 + 9)
  })

  it('keeps only the first action when two share an accelerator (case-insensitive)', () => {
    const a = actions()
    // "pause" collides with SFX slot 1 of the default modifier, and "stop" differs only in case.
    const config = { ...HotkeysSchema.parse({ pause: 'CommandOrControl+Alt+1' }), stop: 'commandorcontrol+alt+1' }
    const bindings = hotkeyBindings(config, a)
    const matches = bindings.filter(([k]) => k.toLowerCase() === 'commandorcontrol+alt+1')
    expect(matches).toHaveLength(1)
    matches[0]![1]()
    expect(a.pause).toHaveBeenCalled()
    expect(a.stop).not.toHaveBeenCalled()
    expect(a.sfx).not.toHaveBeenCalled()
    // pause, panic, next + nine slots, minus slot 1 which pause already owns.
    expect(bindings).toHaveLength(3 + 9 - 1)
  })

  it('uses the configured SFX modifier', () => {
    const a = actions()
    const bindings = hotkeyBindings(HotkeysSchema.parse({ sfxModifier: 'Alt+Shift' }), a)
    const slot5 = bindings.find(([k]) => k === 'Alt+Shift+5')
    expect(slot5).toBeDefined()
    slot5![1]()
    expect(a.sfx).toHaveBeenCalledWith(5)
  })
})

describe('hotkey recorder', () => {
  const press = (code: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) =>
    toAccelerator({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods })

  it('turns key presses into valid Electron accelerators', () => {
    const cases = [
      press('KeyP', { ctrlKey: true, altKey: true }),
      press('Digit0', { ctrlKey: true, shiftKey: true }),
      press('Numpad7', { altKey: true }),
      press('F13', { metaKey: true }),
      press('ArrowUp', { ctrlKey: true }),
      press('Space', { ctrlKey: true, altKey: true })
    ]
    expect(cases).toEqual([
      'CommandOrControl+Alt+P',
      'CommandOrControl+Shift+0',
      'Alt+num7',
      'Super+F13',
      'CommandOrControl+Up',
      'CommandOrControl+Alt+Space'
    ])
    for (const accelerator of cases) expect(AcceleratorSchema.safeParse(accelerator).success).toBe(true)
  })

  it('refuses keys without Ctrl, Alt or Win, and keys Electron cannot bind', () => {
    expect(press('KeyP')).toBeNull()
    expect(press('KeyP', { shiftKey: true })).toBeNull()
    expect(press('Backquote', { ctrlKey: true })).toBeNull()
  })

  it('shows accelerators the way Windows users read them', () => {
    expect(acceleratorKeys('CommandOrControl+Alt+num7')).toEqual(['Ctrl', 'Alt', 'Num 7'])
    expect(acceleratorKeys('Super+Shift+F1')).toEqual(['Win', 'Shift', 'F1'])
    expect(acceleratorKeys('')).toEqual([])
  })
})

describe('settings schema', () => {
  it('fills every new customisation group when reading a settings file from an older version', () => {
    const old = { schemaVersion: 1, language: 'th', crossfadeMs: 4000, globalHotkeys: false }
    const s = SettingsSchema.parse(old)
    expect(s.crossfadeMs).toBe(4000)
    expect(s.appearance).toEqual({
      theme: 'dark',
      accent: 'indigo',
      scale: 1,
      radius: 'round',
      density: 'comfortable',
      iconWeight: 'regular',
      reduceMotion: false
    })
    expect(s.layout.sfxPanel).toBe('right')
    expect(s.layout.sfxColumns).toBe(3)
    expect(s.playback).toEqual({ stopFadeMs: 1500, ambienceFadeMs: 2000, sfxPolyphony: 4, sfxPress: 'stop', duckDb: 0, repeat: 'off' })
    expect(s.hotkeys.pause).toBe('CommandOrControl+Alt+0')
  })

  it('keeps saved values and defaults only the missing ones inside a group', () => {
    const s = SettingsSchema.parse({ schemaVersion: 1, appearance: { theme: 'light', accent: 'green' }, layout: { sfxColumns: 5 } })
    expect(s.appearance.theme).toBe('light')
    expect(s.appearance.accent).toBe('green')
    expect(s.appearance.density).toBe('comfortable')
    expect(s.layout.sfxColumns).toBe(5)
    expect(s.layout.showMixer).toBe(true)
  })

  it('rejects out-of-range or malformed values', () => {
    expect(SettingsSchema.safeParse({ schemaVersion: 1, appearance: { scale: 3 } }).success).toBe(false)
    expect(SettingsSchema.safeParse({ schemaVersion: 1, layout: { sfxColumns: 9 } }).success).toBe(false)
    expect(SettingsSchema.safeParse({ schemaVersion: 1, hotkeys: { pause: 'P' } }).success).toBe(false)
    expect(SettingsSchema.safeParse({ schemaVersion: 1, playback: { duckDb: 6 } }).success).toBe(false)
  })
})
