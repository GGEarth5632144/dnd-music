import { globalShortcut } from 'electron'
import { GLOBAL_HOTKEY_ACTIONS, QUICK_SLOTS, type GlobalHotkeyAction, type Hotkeys } from '@shared/types'
import { logger } from './logger'

export interface HotkeyActions extends Record<GlobalHotkeyAction, () => void> {
  sfx: (slot: number) => void
  scene: (sceneId: string) => void
}

export interface SceneHotkey {
  id: string
  hotkey: string
}

/**
 * All accelerators a configuration would register, in order: app actions, SFX quick slots, then scenes.
 * Exported for tests.
 */
export function hotkeyBindings(config: Hotkeys, actions: HotkeyActions, scenes: SceneHotkey[] = []): [string, () => void][] {
  const bindings: [string, () => void][] = []
  for (const action of GLOBAL_HOTKEY_ACTIONS) {
    const accelerator = config[action]
    if (accelerator) bindings.push([accelerator, actions[action]])
  }
  for (let slot = 1; slot <= QUICK_SLOTS; slot++) bindings.push([`${config.sfxModifier}+${slot}`, () => actions.sfx(slot)])
  for (const scene of scenes) if (scene.hotkey) bindings.push([scene.hotkey, () => actions.scene(scene.id)])
  // The same accelerator bound twice would silently replace the first action; keep the first only.
  const seen = new Set<string>()
  return bindings.filter(([accelerator]) => {
    const key = accelerator.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * System-wide shortcuts, configurable in Settings > Hotkeys. Defaults all include Ctrl+Alt so typing in
 * Discord or a VTT never triggers them. Returns the accelerators that another program already owns.
 */
export function registerGlobalHotkeys(enabled: boolean, config: Hotkeys, actions: HotkeyActions, scenes: SceneHotkey[] = []): string[] {
  globalShortcut.unregisterAll()
  if (!enabled) return []
  const failed: string[] = []
  for (const [accelerator, action] of hotkeyBindings(config, actions, scenes)) {
    try {
      if (!globalShortcut.register(accelerator, action)) failed.push(accelerator)
    } catch (error) {
      logger.warn(`Could not register ${accelerator}`, error)
      failed.push(accelerator)
    }
  }
  if (failed.length > 0) logger.warn(`Global hotkeys already in use: ${failed.join(', ')}`)
  return failed
}

export function unregisterGlobalHotkeys(): void {
  globalShortcut.unregisterAll()
}
