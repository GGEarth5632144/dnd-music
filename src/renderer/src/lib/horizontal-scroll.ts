import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { createBounceFilter } from './wheel-bounce'

/** How far one arrow click scrolls: most of the visible row, so the next cards slide into view. */
const ARROW_SCROLL = 0.8

/**
 * Keeps track of whether a horizontal row can scroll further left or right, and turns the mouse wheel into
 * horizontal scrolling (a plain wheel only scrolls vertically, which this row cannot).
 */
export function useHorizontalScroll<T extends HTMLElement>(): {
  ref: RefObject<T | null>
  canLeft: boolean
  canRight: boolean
  scrollBy: (direction: -1 | 1) => void
} {
  const ref = useRef<T>(null)
  const [edges, setEdges] = useState({ canLeft: false, canRight: false })
  const update = useCallback(() => {
    const el = ref.current
    if (!el) return
    const canLeft = el.scrollLeft > 1
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setEdges((prev) => (prev.canLeft === canLeft && prev.canRight === canRight ? prev : { canLeft, canRight }))
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const notBounce = createBounceFilter()
    const onWheel = (e: WheelEvent): void => {
      // Trackpads already scroll sideways; only translate a mostly vertical wheel.
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return
      e.preventDefault()
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * el.clientWidth : e.deltaY
      // A worn wheel's stray notch the wrong way would make the row jump back (most visible at its end).
      if (!notBounce(px, e.timeStamp)) return
      el.scrollLeft += px
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    update()
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [update])

  return {
    ref,
    ...edges,
    scrollBy: (direction) => {
      const el = ref.current
      if (el) el.scrollBy({ left: direction * el.clientWidth * ARROW_SCROLL, behavior: 'smooth' })
    }
  }
}

/** Fades the edge that has more content behind it, so a cut-off card reads as "scroll for more". */
export function edgeFadeMask(canLeft: boolean, canRight: boolean): string | undefined {
  if (canLeft && canRight) return 'linear-gradient(to right, transparent, black 3rem, black calc(100% - 3rem), transparent)'
  if (canLeft) return 'linear-gradient(to right, transparent, black 3rem)'
  if (canRight) return 'linear-gradient(to right, black calc(100% - 3rem), transparent)'
  return undefined
}
