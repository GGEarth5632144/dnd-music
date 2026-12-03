import { displayName, type LocalizedText } from '@shared/types'

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00'
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '-'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

/** A tab, pad or scene name as shown: user names as typed, built-in names in English. */
export function text(value: LocalizedText): string {
  return displayName(value)
}

/** "CommandOrControl+Alt+P" shown as ["Ctrl", "Alt", "P"]. */
export function acceleratorKeys(accelerator: string): string[] {
  if (!accelerator) return []
  return accelerator.split('+').map((k) => (k === 'CommandOrControl' || k === 'Control' ? 'Ctrl' : k === 'Super' ? 'Win' : k.startsWith('num') ? `Num ${k.slice(3)}` : k))
}

const KEY_NAMES: Record<string, string> = {
  Space: 'Space',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert',
  Delete: 'Delete'
}

/** Turns a key press into an Electron accelerator ("CommandOrControl+Alt+P"), or null if it cannot be one. */
export interface KeyPress {
  code: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}

export function toAccelerator(e: KeyPress): string | null {
  let key: string | undefined
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3)
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5)
  else if (/^Numpad[0-9]$/.test(e.code)) key = `num${e.code.slice(6)}`
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.code)) key = e.code
  else key = KEY_NAMES[e.code]
  // Global shortcuts need Ctrl, Alt or Win, or they would steal normal typing in every other program.
  if (!key || !(e.ctrlKey || e.altKey || e.metaKey)) return null
  const mods = [e.ctrlKey && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean)
  return [...mods, key].join('+')
}
