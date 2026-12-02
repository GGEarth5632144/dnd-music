import { useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { ArrowCounterClockwiseIcon, KeyboardIcon, XIcon } from '@phosphor-icons/react'
import {
  GLOBAL_HOTKEY_ACTIONS,
  HotkeysSchema,
  PlaybackSettingsSchema,
  SFX_MODIFIERS,
  type GlobalHotkeyAction,
  type Hotkeys,
  type PlaybackSettings
} from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renderer/components/ui/select'
import { acceleratorKeys, toAccelerator } from '../../lib/format'
import { patchGroup, updateSettings, useStore } from '../../lib/store'
import { Group, IconButton, Row, Shortcut } from '../../components/common'
import { SegmentRow, SliderRow, SwitchRow, seconds } from './controls'

export function PlaybackSection() {
  const { t } = useTranslation()
  const crossfadeMs = useStore((s) => s.settings!.crossfadeMs)
  const p = useStore((s) => s.settings!.playback)
  const set = (patch: Partial<PlaybackSettings>): void => patchGroup('playback', patch)

  return (
    <div className="space-y-8">
      <Group title={t('settings.playback.fadesTitle')}>
        <SliderRow
          label={t('settings.crossfade')}
          hint={t('settings.playback.crossfadeHint')}
          value={crossfadeMs / 1000}
          min={0}
          max={15}
          step={0.5}
          format={(v) => seconds(v * 1000)}
          onChange={(v) => void updateSettings({ crossfadeMs: Math.round(v * 1000) })}
        />
        <SliderRow
          label={t('settings.playback.stopFade')}
          value={p.stopFadeMs / 1000}
          min={0}
          max={10}
          step={0.25}
          format={(v) => seconds(v * 1000)}
          onChange={(v) => set({ stopFadeMs: Math.round(v * 1000) })}
        />
        <SliderRow
          label={t('settings.playback.ambienceFade')}
          value={p.ambienceFadeMs / 1000}
          min={0}
          max={10}
          step={0.25}
          format={(v) => seconds(v * 1000)}
          onChange={(v) => set({ ambienceFadeMs: Math.round(v * 1000) })}
        />
      </Group>

      <Group title={t('settings.playback.sfxTitle')}>
        <SliderRow
          label={t('settings.playback.polyphony')}
          hint={t('settings.playback.polyphonyHint')}
          value={p.sfxPolyphony}
          min={1}
          max={8}
          step={1}
          format={(v) => String(v)}
          onChange={(sfxPolyphony) => set({ sfxPolyphony })}
        />
        <SegmentRow
          label={t('settings.playback.retrigger')}
          hint={t(`settings.playback.retriggerHint.${p.sfxRetrigger}`)}
          value={p.sfxRetrigger}
          options={[
            { value: 'overlap', label: t('settings.playback.retriggers.overlap') },
            { value: 'restart', label: t('settings.playback.retriggers.restart') }
          ]}
          onChange={(sfxRetrigger) => set({ sfxRetrigger })}
        />
        <SliderRow
          label={t('settings.playback.duck')}
          hint={t('settings.playback.duckHint')}
          value={p.duckDb}
          min={-24}
          max={0}
          step={1}
          format={(v) => (v === 0 ? t('settings.off') : `${v} dB`)}
          onChange={(duckDb) => set({ duckDb })}
        />
      </Group>

      <Button variant="secondary" onClick={() => patchGroup('playback', PlaybackSettingsSchema.parse({}))}>
        <ArrowCounterClockwiseIcon data-icon="inline-start" />
        {t('settings.resetSection')}
      </Button>
    </div>
  )
}

function HotkeyRecorder({ value, onChange, conflicts }: { value: string; onChange: (accelerator: string) => void; conflicts: string[] }) {
  const { t } = useTranslation()
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (!recording) return
    // Keep the key away from the in-app shortcuts (numbers, Space) listening on window.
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
    <div className="flex flex-col items-end gap-1">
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

export function HotkeysSection() {
  const { t } = useTranslation()
  const enabled = useStore((s) => s.settings!.globalHotkeys)
  const h = useStore((s) => s.settings!.hotkeys)
  const set = (patch: Partial<Hotkeys>): void => patchGroup('hotkeys', patch)
  const sfxKeys = Array.from({ length: 9 }, (_, i) => `${h.sfxModifier}+${i + 1}`)
  const conflictsFor = (action: GlobalHotkeyAction): string[] => [
    ...GLOBAL_HOTKEY_ACTIONS.filter((a) => a !== action).map((a) => h[a]).filter(Boolean),
    ...sfxKeys
  ]

  return (
    <div className="space-y-8">
      <Group footer={t('settings.hotkeys.globalHint')}>
        <SwitchRow label={t('settings.globalHotkeys')} checked={enabled} onChange={(globalHotkeys) => void updateSettings({ globalHotkeys })} />
      </Group>

      <Group title={t('settings.hotkeys.globalTitle')}>
        {GLOBAL_HOTKEY_ACTIONS.map((action) => (
          <Row key={action} label={t(`settings.hotkeys.actions.${action}`)} className={cn(!enabled && 'opacity-50')}>
            <HotkeyRecorder value={h[action]} conflicts={conflictsFor(action)} onChange={(accelerator) => set({ [action]: accelerator })} />
          </Row>
        ))}
        <Row label={t('settings.hotkeys.sfxSlots')} hint={t('settings.hotkeys.sfxSlotsHint')} className={cn(!enabled && 'opacity-50')}>
          <Select value={h.sfxModifier} onValueChange={(v) => set({ sfxModifier: v as Hotkeys['sfxModifier'] })}>
            <SelectTrigger size="sm" className="min-w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {SFX_MODIFIERS.map((modifier) => (
                <SelectItem key={modifier} value={modifier}>
                  {[...acceleratorKeys(modifier), '1-9'].join(' + ')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
      </Group>

      <Group title={t('settings.hotkeys.inAppTitle')}>
        <SwitchRow label={t('settings.hotkeys.numberKeys')} hint={t('settings.hotkeys.numberKeysHint')} checked={h.numberKeys} onChange={(numberKeys) => set({ numberKeys })} />
        <SwitchRow label={t('settings.hotkeys.spaceToPause')} checked={h.spaceToPause} onChange={(spaceToPause) => set({ spaceToPause })} />
        <Row label={t('common.panic')}>
          <Shortcut accelerator="Shift+Esc" />
        </Row>
      </Group>

      <Button variant="secondary" onClick={() => patchGroup('hotkeys', HotkeysSchema.parse({}))}>
        <KeyboardIcon data-icon="inline-start" />
        {t('settings.resetSection')}
      </Button>
    </div>
  )
}
