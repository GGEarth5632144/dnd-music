import { globalShortcut } from 'electron'
import { QUICK_SLOTS } from '@shared/types'
import { logger } from './logger'

export interface HotkeyActions {
  sfx: (slot: number) => void
  togglePause: () => void
  panic: () => void
}

/**
 * System-wide shortcuts. Every one includes Ctrl+Alt so typing in Discord or a VTT never triggers them.
 * Returns the accelerators that another program already owns.
 */
export function registerGlobalHotkeys(enabled: boolean, actions: HotkeyActions): string[] {
  globalShortcut.unregisterAll()
  if (!enabled) return []
  const bindings: [string, () => void][] = [
    ['CommandOrControl+Alt+0', actions.togglePause],
    ['CommandOrControl+Alt+P', actions.panic]
  ]
  for (let slot = 1; slot <= QUICK_SLOTS; slot++) bindings.push([`CommandOrControl+Alt+${slot}`, () => actions.sfx(slot)])

  const failed: string[] = []
  for (const [accelerator, action] of bindings) {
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
