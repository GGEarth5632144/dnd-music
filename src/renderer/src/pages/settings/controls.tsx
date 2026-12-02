import { useEffect, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import type { Icon } from '@phosphor-icons/react'
import { Slider } from '@renderer/components/ui/slider'
import { Switch } from '@renderer/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Row } from '../../components/common'

/**
 * Slider row that only saves when the thumb is released (onValueCommit): dragging stays smooth and the
 * settings file is written once, not on every pixel.
 */
export function SliderRow({
  label,
  hint,
  value,
  min,
  max,
  step,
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
  format: (value: number) => string
  disabled?: boolean
  onChange: (value: number) => void
}) {
  const [local, setLocal] = useState(value)
  useEffect(() => setLocal(value), [value])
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
        onValueCommit={([v]) => v !== undefined && v !== value && onChange(v)}
      />
      <span className={cn('w-16 text-right text-[0.8125rem] tabular-nums', disabled && 'opacity-50')}>{format(local)}</span>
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

/** iOS-style segmented control built from the shadcn ToggleGroup. */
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
  return (
    <ToggleGroup
      type="single"
      spacing={0}
      value={value}
      disabled={disabled}
      onValueChange={(v) => v && onChange(v as T)}
      className={cn('rounded-full bg-muted p-[3px]', className)}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="h-7 rounded-full! px-3 text-xs text-muted-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs dark:data-[state=on]:bg-foreground/20"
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
