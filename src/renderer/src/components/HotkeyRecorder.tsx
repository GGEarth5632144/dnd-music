import { useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { XIcon } from '@phosphor-icons/react'
import { GLOBAL_HOTKEY_ACTIONS, QUICK_SLOTS, type GlobalHotkeyAction, type Scene, type Settings } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { acceleratorKeys, toAccelerator } from '../lib/format'
import { IconButton, Shortcut } from './common'

/**
 * Every global shortcut already taken, except the one being edited: app actions (pause, panic, ...),
 * the nine SFX quick slots and scene keys.
 */
export function hotkeysInUse(settings: Settings, scenes: Scene[], except: { action?: GlobalHotkeyAction; sceneId?: string }): string[] {
  const h = settings.hotkeys
  return [
    ...GLOBAL_HOTKEY_ACTIONS.filter((a) => a !== except.action).map((a) => h[a]),
    ...Array.from({ length: QUICK_SLOTS }, (_, i) => `${h.sfxModifier}+${i + 1}`),
    ...scenes.filter((s) => s.id !== except.sceneId).map((s) => s.hotkey)
  ].filter(Boolean)
}

/** Click, then press a key combination with Ctrl, Alt or Win. Esc cancels; a key already in use is refused. */
export function HotkeyRecorder({
  value,
  onChange,
  conflicts,
  className
}: {
  value: string
  onChange: (accelerator: string) => void
  conflicts: string[]
  className?: string
}) {
  const { t } = useTranslation()
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (!recording) return
    // Keep the key away from the in-app shortcuts (numbers, Space) listening on window, and from dialogs (Esc).
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') {
      setRecording(false)
      return
    }
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return
    const accelerator = toAccelerator(e.nativeEvent)
    if (!accelerator) {
      setError(t('settings.hotkeys.needModifier'))
      return
    }
    if (conflicts.some((c) => c.toLowerCase() === accelerator.toLowerCase())) {
      setError(t('settings.hotkeys.inUse', { keys: acceleratorKeys(accelerator).join('+') }))
      return
    }
    setError(null)
    setRecording(false)
    onChange(accelerator)
  }

  return (
    <div className={cn('flex flex-col items-end gap-1', className)}>
      <div className="flex items-center gap-1">
        <Button
          variant={recording ? 'default' : 'secondary'}
          size="sm"
          className={cn('min-w-36 justify-center', recording && 'animate-pulse')}
          onClick={() => {
            setError(null)
            setRecording(!recording)
          }}
          onBlur={() => setRecording(false)}
          onKeyDown={onKeyDown}
        >
          {recording ? (
            t('settings.hotkeys.pressKeys')
          ) : value ? (
            <Shortcut accelerator={value} />
          ) : (
            <span className="text-muted-foreground">{t('settings.hotkeys.notSet')}</span>
          )}
        </Button>
        <IconButton icon={XIcon} size="icon-sm" label={t('settings.hotkeys.clear')} disabled={!value} onClick={() => onChange('')} />
      </div>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  )
}
