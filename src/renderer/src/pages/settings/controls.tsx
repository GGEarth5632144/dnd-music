import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import type { Icon } from '@phosphor-icons/react'
import { Input } from '@renderer/components/ui/input'
import { Slider } from '@renderer/components/ui/slider'
import { Switch } from '@renderer/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Row } from '../../components/common'
import { SlidingIndicator } from '../../lib/motion'
import { snapToStep } from '../../lib/wheel-steps'

function decimalsOf(value: number): number {
  return (String(Number(value.toFixed(6))).split('.')[1] ?? '').length
}

/**
 * The value beside a Settings slider, which can also be typed. It shows the formatted value ("100%", "1.5 s",
 * "Off"); clicked, it shows the bare number to edit. Enter or leaving the field saves it (snapped to the slider's
 * steps and range), Escape puts it back, and the arrow keys move it a step.
 */
function NumberField({
  value,
  min,
  max,
  step,
  scale,
  format,
  label,
  disabled,
  onCommit
}: {
  value: number
  min: number
  max: number
  step: number
  scale: number
  format: (value: number) => string
  label?: string
  disabled?: boolean
  onCommit: (value: number) => void
}) {
  /** The text being typed; null while the field is not being edited. */
  const [draft, setDraft] = useState<string | null>(null)
  const cancelled = useRef(false)
  const decimals = decimalsOf(step * scale)
  const shown = (v: number): string => String(Number((v * scale).toFixed(decimals)))

  const save = (): void => {
    const text = draft
    setDraft(null)
    if (cancelled.current || text === null) {
      cancelled.current = false
      return
    }
    const typed = Number(text.replace(',', '.').replace(/[^\d.-]/g, ''))
    if (text.trim() === '' || !Number.isFinite(typed)) return
    onCommit(snapToStep(typed / scale, min, max, step))
  }

  return (
    <Input
      value={draft ?? format(value)}
      disabled={disabled}
      inputMode="decimal"
      aria-label={label}
      className="h-8 w-20 px-2.5 text-right text-[0.8125rem] tabular-nums"
      onFocus={(e) => {
        setDraft(shown(value))
        const input = e.currentTarget
        requestAnimationFrame(() => input.select())
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        else if (e.key === 'Escape') {
          cancelled.current = true
          e.currentTarget.blur()
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          const typed = Number((draft ?? '').replace(',', '.'))
          const from = Number.isFinite(typed) ? typed / scale : value
          setDraft(shown(snapToStep(from + (e.key === 'ArrowUp' ? step : -step), min, max, step)))
        }
      }}
    />
  )
}

/**
 * Slider row that only saves when the thumb is released (onValueCommit): dragging stays smooth and the
 * settings file is written once, not on every pixel. The value beside it can be typed too; `scale` turns the
 * slider value into the number shown there (100 for a percentage).
 */
export function SliderRow({
  label,
  hint,
  value,
  min,
  max,
  step,
  scale = 1,
  format,
  disabled,
  onChange
}: {
  label: ReactNode
  hint?: ReactNode
  value: number
  min: number
  max: number
  step: number
  scale?: number
  format: (value: number) => string
  disabled?: boolean
  onChange: (value: number) => void
}) {
  const [local, setLocal] = useState(value)
  useEffect(() => setLocal(value), [value])
  const commit = (v: number): void => {
    setLocal(v)
    if (v !== value) onChange(v)
  }
  return (
    <Row label={label} hint={hint}>
      <Slider
        className="w-44"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={[local]}
        onValueChange={([v]) => setLocal(v ?? value)}
        onValueCommit={([v]) => v !== undefined && commit(v)}
      />
      <NumberField
        value={local}
        min={min}
        max={max}
        step={step}
        scale={scale}
        format={format}
        label={typeof label === 'string' ? label : undefined}
        disabled={disabled}
        onCommit={commit}
      />
    </Row>
  )
}

export function SwitchRow({
  label,
  hint,
  checked,
  disabled,
  onChange
}: {
  label: ReactNode
  hint?: ReactNode
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <Row label={label} hint={hint}>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </Row>
  )
}

export interface SegmentOption<T extends string> {
  value: T
  label: string
  icon?: Icon
}

/** iOS-style segmented control built from the shadcn ToggleGroup; the chosen segment's highlight slides over. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
  className
}: {
  value: T
  options: SegmentOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <ToggleGroup
      ref={ref}
      type="single"
      spacing={0}
      value={value}
      disabled={disabled}
      onValueChange={(v) => v && onChange(v as T)}
      className={cn('relative rounded-full bg-muted p-[3px]', className)}
    >
      <SlidingIndicator
        containerRef={ref}
        watch={[value, options.length]}
        className="rounded-full bg-background shadow-xs dark:bg-foreground/20"
      />
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="pop relative z-10 h-7 rounded-full! px-3 text-xs text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:bg-transparent data-[state=on]:font-medium data-[state=on]:text-foreground dark:data-[state=on]:bg-transparent"
        >
          {option.icon && <option.icon weight={value === option.value ? 'fill' : undefined} />}
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

export function SegmentRow<T extends string>({
  label,
  hint,
  ...props
}: { label: ReactNode; hint?: ReactNode } & Parameters<typeof Segmented<T>>[0]) {
  return (
    <Row label={label} hint={hint}>
      <Segmented {...props} />
    </Row>
  )
}

export const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`
