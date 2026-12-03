import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import {
  ArrowCounterClockwiseIcon,
  ArrowLineDownIcon,
  ArrowLineLeftIcon,
  ArrowLineRightIcon,
  CheckIcon,
  EyeSlashIcon,
  MonitorIcon,
  MoonIcon,
  SunIcon
} from '@phosphor-icons/react'
import {
  ACCENTS,
  AppearanceSchema,
  DENSITIES,
  ICON_WEIGHTS,
  LayoutSchema,
  RADII,
  SFX_PANEL_POSITIONS,
  THEMES,
  type Appearance,
  type Layout
} from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { ACCENT_SWATCHES } from '../../lib/appearance'
import { patchGroup, useStore } from '../../lib/store'
import { Group, Row } from '../../components/common'
import { SegmentRow, SliderRow, SwitchRow } from './controls'

const THEME_ICONS = { dark: MoonIcon, light: SunIcon, system: MonitorIcon }

/** Small picture of the app in each theme, so the choice is obvious before clicking. */
function ThemePreview({ theme }: { theme: Appearance['theme'] }) {
  const pane = (dark: boolean): string => (dark ? 'bg-[#000] [--c:#1c1c1e] [--l:#3a3a3c]' : 'bg-[#f5f5f7] [--c:#ffffff] [--l:#d1d1d6]')
  const half = (dark: boolean) => (
    <div className={cn('flex h-full flex-1 flex-col gap-1 p-1.5', pane(dark))}>
      <div className="h-1.5 w-1/2 rounded-full bg-(--l)" />
      <div className="flex flex-1 gap-1">
        <div className="flex-1 rounded-md bg-(--c)" />
        <div className="w-1/3 rounded-md bg-(--c)" />
      </div>
      <div className="h-2.5 rounded-md bg-(--c)" />
    </div>
  )
  return (
    <div className="flex h-16 w-24 overflow-hidden rounded-xl ring-1 ring-foreground/10">
      {theme === 'system' ? (
        <>
          {half(false)}
          {half(true)}
        </>
      ) : (
        half(theme === 'dark')
      )}
    </div>
  )
}

export function AppearanceSection() {
  const { t } = useTranslation()
  const a = useStore((s) => s.settings!.appearance)
  const set = (patch: Partial<Appearance>): void => patchGroup('appearance', patch)

  return (
    <div className="space-y-8">
      <Group>
        <div className="flex items-start justify-between gap-6 px-4 py-4">
          <div className="text-sm">{t('settings.appearance.theme')}</div>
          <ToggleGroup type="single" spacing={4} value={a.theme} onValueChange={(v) => v && set({ theme: v as Appearance['theme'] })}>
            {THEMES.map((theme) => {
              const ThemeIcon = THEME_ICONS[theme]
              return (
                <ToggleGroupItem
                  key={theme}
                  value={theme}
                  className="group/theme h-auto flex-col gap-2 rounded-2xl p-1.5 hover:bg-transparent data-[state=on]:bg-transparent"
                >
                  <div className="rounded-[0.9rem] ring-2 ring-transparent ring-offset-2 ring-offset-card group-data-[state=on]/theme:ring-primary">
                    <ThemePreview theme={theme} />
                  </div>
                  <span className="flex items-center gap-1 text-xs text-muted-foreground group-data-[state=on]/theme:text-foreground">
                    <ThemeIcon className="size-3.5" />
                    {t(`settings.appearance.themes.${theme}`)}
                  </span>
                </ToggleGroupItem>
              )
            })}
          </ToggleGroup>
        </div>
        <Row label={t('settings.appearance.accent')}>
          <ToggleGroup type="single" spacing={1} value={a.accent} onValueChange={(v) => v && set({ accent: v as Appearance['accent'] })}>
            {ACCENTS.map((accent) => (
              <Tooltip key={accent}>
                <TooltipTrigger asChild>
                  <ToggleGroupItem
                    value={accent}
                    aria-label={t(`settings.appearance.accents.${accent}`)}
                    className="size-7 min-w-0 rounded-full p-0 hover:bg-transparent data-[state=on]:bg-transparent"
                  >
                    <span
                      className="flex size-5 items-center justify-center rounded-full text-white ring-offset-2 ring-offset-card transition-transform hover:scale-110 in-aria-checked:ring-2 in-aria-checked:ring-foreground/40"
                      style={{ background: ACCENT_SWATCHES[accent] }}
                    >
                      {a.accent === accent && <CheckIcon weight="bold" className="size-3" />}
                    </span>
                  </ToggleGroupItem>
                </TooltipTrigger>
                <TooltipContent>{t(`settings.appearance.accents.${accent}`)}</TooltipContent>
              </Tooltip>
            ))}
          </ToggleGroup>
        </Row>
      </Group>

      <Group title={t('settings.appearance.sizeTitle')}>
        <SliderRow
          label={t('settings.appearance.scale')}
          hint={t('settings.appearance.scaleHint')}
          value={a.scale}
          min={0.8}
          max={1.3}
          step={0.05}
          scale={100}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(scale) => set({ scale: Math.round(scale * 100) / 100 })}
        />
        <SegmentRow
          label={t('settings.appearance.density')}
          hint={t('settings.appearance.densityHint')}
          value={a.density}
          options={DENSITIES.map((d) => ({ value: d, label: t(`settings.appearance.densities.${d}`) }))}
          onChange={(density) => set({ density })}
        />
        <SegmentRow
          label={t('settings.appearance.radius')}
          value={a.radius}
          options={RADII.map((r) => ({ value: r, label: t(`settings.appearance.radii.${r}`) }))}
          onChange={(radius) => set({ radius })}
        />
        <SegmentRow
          label={t('settings.appearance.iconWeight')}
          value={a.iconWeight}
          options={ICON_WEIGHTS.map((w) => ({ value: w, label: t(`settings.appearance.iconWeights.${w}`) }))}
          onChange={(iconWeight) => set({ iconWeight })}
        />
        <SwitchRow
          label={t('settings.appearance.reduceMotion')}
          hint={t('settings.appearance.reduceMotionHint')}
          checked={a.reduceMotion}
          onChange={(reduceMotion) => set({ reduceMotion })}
        />
      </Group>

      <Button variant="secondary" onClick={() => patchGroup('appearance', AppearanceSchema.parse({}))}>
        <ArrowCounterClockwiseIcon data-icon="inline-start" />
        {t('settings.resetSection')}
      </Button>
    </div>
  )
}

const LAYOUT_DEFAULTS = LayoutSchema.parse({})
const PANEL_ICONS = { right: ArrowLineRightIcon, left: ArrowLineLeftIcon, bottom: ArrowLineDownIcon, hidden: EyeSlashIcon }

export function LayoutSection() {
  const { t } = useTranslation()
  const l = useStore((s) => s.settings!.layout)
  const set = (patch: Partial<Layout>): void => patchGroup('layout', patch)

  return (
    <div className="space-y-8">
      <Group title={t('settings.layout.sfxTitle')}>
        <SegmentRow
          label={t('settings.layout.sfxPanel')}
          value={l.sfxPanel}
          options={SFX_PANEL_POSITIONS.map((p) => ({ value: p, label: t(`settings.layout.panels.${p}`), icon: PANEL_ICONS[p] }))}
          onChange={(sfxPanel) => set({ sfxPanel })}
        />
        <SliderRow
          label={t('settings.layout.sfxColumns')}
          hint={t('settings.layout.sfxColumnsHint')}
          value={l.sfxColumns}
          min={2}
          max={6}
          step={1}
          disabled={l.sfxPanel === 'hidden' || l.sfxPanel === 'bottom'}
          format={(v) => String(v)}
          onChange={(sfxColumns) => set({ sfxColumns })}
        />
        <Row label={t('settings.layout.sizes')} hint={t('settings.layout.sizesHint')}>
          <Button
            variant="secondary"
            size="sm"
            disabled={l.sfxSize === LAYOUT_DEFAULTS.sfxSize && l.playerSize === LAYOUT_DEFAULTS.playerSize}
            onClick={() => set({ sfxSize: LAYOUT_DEFAULTS.sfxSize, playerSize: LAYOUT_DEFAULTS.playerSize })}
          >
            {t('settings.layout.resetSizes')}
          </Button>
        </Row>
      </Group>
      <Group title={t('settings.layout.showTitle')}>
        <SwitchRow
          label={t('settings.layout.showScenes')}
          hint={t('settings.layout.showScenesHint')}
          checked={l.showScenes}
          onChange={(showScenes) => set({ showScenes })}
        />
        <SwitchRow label={t('settings.layout.showTabIcons')} checked={l.showTabIcons} onChange={(showTabIcons) => set({ showTabIcons })} />
        <SwitchRow label={t('settings.layout.showTags')} checked={l.showTags} onChange={(showTags) => set({ showTags })} />
        <SwitchRow
          label={t('settings.layout.showMixer')}
          hint={t('settings.layout.showMixerHint')}
          checked={l.showMixer}
          onChange={(showMixer) => set({ showMixer })}
        />
      </Group>
      <Button variant="secondary" onClick={() => patchGroup('layout', LayoutSchema.parse({}))}>
        <ArrowCounterClockwiseIcon data-icon="inline-start" />
        {t('settings.resetSection')}
      </Button>
    </div>
  )
}
