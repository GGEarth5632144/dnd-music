import * as React from "react"
import { cn } from "cn"
import { Slider as SliderPrimitive } from "radix-ui"
import { useWheelAdjust } from "@renderer/lib/wheel-adjust"

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  step = 1,
  ref,
  wheel = false,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> & {
  /** Let the mouse wheel and touchpad move it (one thumb only). Off for form and Settings sliders. */
  wheel?: boolean
}) {
  const rootRef = React.useRef<HTMLSpanElement>(null)
  const setRef = React.useCallback(
    (node: HTMLSpanElement | null) => {
      rootRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref]
  )
  useWheelAdjust(rootRef, {
    value: value?.length === 1 ? value[0] : undefined,
    min,
    max,
    step,
    disabled: props.disabled || !wheel,
    onChange: (v) => props.onValueChange?.([v]),
    onCommit: (v) => props.onValueCommit?.([v]),
  })

  const _values = React.useMemo(
    () =>
      Array.isArray(value)
        ? value
        : Array.isArray(defaultValue)
          ? defaultValue
          : [min, max],
    [value, defaultValue, min, max]
  )

  return (
    <SliderPrimitive.Root
      ref={setRef}
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      step={step}
      className={cn(
        "relative flex w-full touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col",
        className
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative grow overflow-hidden rounded-full bg-foreground/12 data-horizontal:h-1 data-horizontal:w-full data-vertical:h-full data-vertical:w-1"
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className="absolute bg-primary select-none data-horizontal:h-full data-vertical:w-full"
        />
      </SliderPrimitive.Track>
      {Array.from({ length: _values.length }, (_, index) => (
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          key={index}
          className="block size-4 shrink-0 rounded-full bg-white shadow-[0_1px_4px_rgb(0_0_0/0.35)] ring-ring/50 transition-[box-shadow,transform] select-none hover:scale-110 focus-visible:ring-4 focus-visible:outline-hidden disabled:pointer-events-none disabled:opacity-50"
        />
      ))}
    </SliderPrimitive.Root>
  )
}

export { Slider }
