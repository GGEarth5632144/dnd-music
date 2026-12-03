import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { ArrowCounterClockwiseIcon, KeyboardIcon } from '@phosphor-icons/react'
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
import { call } from '../../lib/api'
import { acceleratorKeys, text } from '../../lib/format'
import { tabIcon } from '../../lib/icons'
import { attempt, patchGroup, updateSettings, useStore } from '../../lib/store'
import { Group, Row, Shortcut } from '../../components/common'
import { HotkeyRecorder, hotkeysInUse } from '../../components/HotkeyRecorder'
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
          hint={t(`settings.playback.retriggerHint.${p.sfxPress}`)}
          value={p.sfxPress}
          options={[
            { value: 'stop', label: t('settings.playback.retriggers.stop') },
            { value: 'overlap', label: t('settings.playback.retriggers.overlap') },
            { value: 'restart', label: t('settings.playback.retriggers.restart') }
          ]}
          onChange={(sfxPress) => set({ sfxPress })}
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

export function HotkeysSection() {
  const { t } = useTranslation()
  const enabled = useStore((s) => s.settings!.globalHotkeys)
  const settings = useStore((s) => s.settings)!
  const scenes = useStore((s) => s.library!.scenes)
  const h = settings.hotkeys
  const set = (patch: Partial<Hotkeys>): void => patchGroup('hotkeys', patch)
  const conflictsFor = (action: GlobalHotkeyAction): string[] => hotkeysInUse(settings, scenes, { action })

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

      {scenes.length > 0 && (
        <Group title={t('settings.hotkeys.scenesTitle')} footer={t('settings.hotkeys.scenesHint')}>
          {scenes.map((scene) => {
            const SceneIcon = tabIcon(scene.icon)
            return (
              <Row
                key={scene.id}
                label={
                  <span className="flex items-center gap-2">
                    <SceneIcon className="size-4 text-muted-foreground" />
                    {text(scene.name)}
                  </span>
                }
                className={cn(!enabled && 'opacity-50')}
              >
                <HotkeyRecorder
                  value={scene.hotkey}
                  conflicts={hotkeysInUse(settings, scenes, { sceneId: scene.id })}
                  onChange={(hotkey) => void attempt(call('scenes.update', { id: scene.id, hotkey }))}
                />
              </Row>
            )
          })}
        </Group>
      )}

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
