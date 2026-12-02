import { useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'

/** Which edge of the container the resized panel sits on; the size is a percentage of the container. */
export type SplitEdge = 'left' | 'right' | 'bottom'

const KEY_STEP = 2

/**
 * A panel size the DM can drag. While dragging only this component's state changes (no settings write per
 * pixel); the size is saved once on release. Double-click puts the default back.
 */
export function useSplitSize(saved: number, onCommit: (size: number) => void): {
  size: number
  setLive: (size: number | null) => void
  commit: (size: number) => void
} {
  const [live, setLive] = useState<number | null>(null)
  return {
    size: live ?? saved,
    setLive,
    commit: (size) => {
      setLive(null)
      if (size !== saved) onCommit(size)
    }
  }
}

/** The thin bar between two panels. It fills the gap that used to separate them, so the layout does not move. */
export function Splitter({
  edge,
  container,
  size,
  min,
  max,
  defaultSize,
  onLive,
  onCommit,
  className
}: {
  edge: SplitEdge
  container: RefObject<HTMLElement | null>
  size: number
  min: number
  max: number
  defaultSize: number
  onLive: (size: number | null) => void
  onCommit: (size: number) => void
  className?: string
}) {
  const { t } = useTranslation()
  const dragging = useRef<number | null>(null)
  const [active, setActive] = useState(false)
  const vertical = edge === 'bottom'
  const clamp = (v: number): number => Math.round(Math.min(max, Math.max(min, v)) * 10) / 10

  const sizeAt = (x: number, y: number): number | null => {
    const rect = container.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return null
    if (edge === 'right') return clamp(((rect.right - x) / rect.width) * 100)
    if (edge === 'left') return clamp(((x - rect.left) / rect.width) * 100)
    return clamp(((rect.bottom - y) / rect.height) * 100)
  }

  return (
    <div
      role="separator"
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      aria-valuenow={size}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-label={t('layout.resize')}
      title={t('layout.resizeHint')}
      tabIndex={0}
      className={cn(
        'group/split relative flex shrink-0 touch-none items-center justify-center outline-none select-none',
        vertical ? 'h-3 cursor-row-resize' : 'w-3 cursor-col-resize',
        className
      )}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        dragging.current = size
        setActive(true)
      }}
      onPointerMove={(e) => {
        if (dragging.current === null) return
        const next = sizeAt(e.clientX, e.clientY)
        if (next !== null) {
          dragging.current = next
          onLive(next)
        }
      }}
      onPointerUp={(e) => {
        if (dragging.current === null) return
        e.currentTarget.releasePointerCapture(e.pointerId)
        const final = dragging.current
        dragging.current = null
        setActive(false)
        onCommit(final)
      }}
      onLostPointerCapture={() => {
        if (dragging.current === null) return
        const final = dragging.current
        dragging.current = null
        setActive(false)
        onCommit(final)
      }}
      onDoubleClick={() => {
        onLive(null)
        onCommit(defaultSize)
      }}
      onKeyDown={(e) => {
        // Arrow keys grow the panel towards the arrow's direction.
        const grow = { right: 'ArrowLeft', left: 'ArrowRight', bottom: 'ArrowUp' }[edge]
        const shrink = { right: 'ArrowRight', left: 'ArrowLeft', bottom: 'ArrowDown' }[edge]
        if (e.key !== grow && e.key !== shrink) return
        e.preventDefault()
        onCommit(clamp(size + (e.key === grow ? KEY_STEP : -KEY_STEP)))
      }}
    >
      <span
        className={cn(
          'rounded-full bg-foreground/0 transition-colors group-hover/split:bg-foreground/25 group-focus-visible/split:bg-primary',
          vertical ? 'h-1 w-10' : 'h-10 w-1',
          active && 'bg-primary group-hover/split:bg-primary'
        )}
      />
    </div>
  )
}
