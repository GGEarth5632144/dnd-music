import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { cn } from 'cn'

/** The chosen item in any of the app's switches: Radix toggles/tabs, or a plain element marked data-active. */
const ACTIVE = '[aria-checked="true"], [aria-selected="true"], [data-active="true"]'
const SPRING = 'cubic-bezier(0.32, 1.25, 0.5, 1)'

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/**
 * A highlight that glides to the chosen item of a switch (tabs, segmented buttons, filter chips) instead of
 * jumping. Place it inside the positioned element that holds the items; the items should sit above it
 * (`relative z-10`) with a transparent background when chosen. `watch` lists what moves the choice or the
 * layout (the value, the order of items).
 */
export function SlidingIndicator({
  containerRef,
  watch,
  className,
  hidden
}: {
  containerRef: RefObject<HTMLElement | null>
  watch: unknown[]
  className?: string
  hidden?: boolean
}) {
  const [box, setBox] = useState<Box | null>(null)
  /** No glide for the first placement, or the highlight would fly in from the corner. */
  const placed = useRef(false)
  const [animate, setAnimate] = useState(false)

  const measure = (): void => {
    const container = containerRef.current
    const active = container?.querySelector<HTMLElement>(ACTIVE)
    if (!container || !active) {
      setBox(null)
      return
    }
    const outer = container.getBoundingClientRect()
    const inner = active.getBoundingClientRect()
    const next = {
      x: inner.left - outer.left - container.clientLeft + container.scrollLeft,
      y: inner.top - outer.top - container.clientTop + container.scrollTop,
      width: inner.width,
      height: inner.height
    }
    setBox((prev) =>
      prev && prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height ? prev : next
    )
  }

  // Measured before paint, so the highlight is never a frame behind the chosen item.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(measure, watch)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    // Fonts loading, the window resizing or a label changing all move the items.
    const observer = new ResizeObserver(() => measure())
    observer.observe(container)
    for (const child of Array.from(container.children)) observer.observe(child)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef, ...watch])

  useEffect(() => {
    if (box && !placed.current) {
      placed.current = true
      // Turn the glide on after the first placement has painted.
      const frame = requestAnimationFrame(() => setAnimate(!reducedMotion()))
      return () => cancelAnimationFrame(frame)
    }
    return undefined
  }, [box])

  if (!box || hidden) return null
  const style: CSSProperties = {
    width: box.width,
    height: box.height,
    transform: `translate(${box.x}px, ${box.y}px)`,
    transition: animate ? `transform 320ms ${SPRING}, width 320ms ${SPRING}, height 320ms ${SPRING}` : 'none'
  }
  return <span aria-hidden className={cn('pointer-events-none absolute top-0 left-0 z-0', className)} style={style} />
}

/**
 * Lets new content slide in from the side the highlight moved to (or rise in when there is no direction) when
 * `key` changes, without remounting anything. Skips the first render and respects reduced motion.
 */
export function useEnterAnimation(ref: RefObject<HTMLElement | null>, key: unknown, order?: readonly unknown[], axis: 'x' | 'y' = 'x'): void {
  const previous = useRef(key)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = key
    const el = ref.current
    if (before === key || !el || reducedMotion() || typeof el.animate !== 'function') return
    const from = order ? order.indexOf(before) : -1
    const to = order ? order.indexOf(key) : -1
    const direction = from === -1 || to === -1 ? 0 : to > from ? 1 : -1
    const offset = direction === 0 ? 'translateY(6px)' : axis === 'y' ? `translateY(${direction * 10}px)` : `translateX(${direction * 14}px)`
    el.animate([{ opacity: 0, transform: offset }, { opacity: 1, transform: 'none' }], {
      duration: 240,
      easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'
    })
  }, [ref, key, order, axis])
}
