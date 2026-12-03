import { useEffect, useRef, type RefObject } from 'react'
import { createBounceFilter } from './wheel-bounce'
import { GESTURE_GAP_MS, createWheelStepper, snapToStep, wheelAmount } from './wheel-steps'

/** A slider that saves on release (Settings) is saved this long after the wheel stops. */
const COMMIT_DELAY_MS = 300

/**
 * Which element the current wheel gesture started on. Scrolling a page that carries a slider under the pointer
 * keeps scrolling the page; only a gesture that starts on the slider moves it.
 */
const gesture = { last: Number.NEGATIVE_INFINITY, owner: null as EventTarget | null }
let tracking = false
function trackGestures(): void {
  if (tracking || typeof window === 'undefined') return
  tracking = true
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.timeStamp - gesture.last > GESTURE_GAP_MS) gesture.owner = e.target
      gesture.last = e.timeStamp
    },
    { capture: true, passive: true }
  )
}

export interface WheelAdjustOptions {
  value: number | undefined
  min: number
  max: number
  step: number
  disabled?: boolean
  onChange?: (value: number) => void
  /** Called once the wheel has stopped, like a slider's release. */
  onCommit?: (value: number) => void
}

/**
 * Lets the mouse wheel (up = more) and a touchpad (up or right = more) move a slider. The wheel works over the
 * slider's nearest `data-wheel-zone` ancestor when it has one (an invisible area around it), else over the slider.
 */
export function useWheelAdjust(ref: RefObject<HTMLElement | null>, options: WheelAdjustOptions): void {
  const latest = useRef(options)
  latest.current = options

  useEffect(() => {
    trackGestures()
    const slider = ref.current
    if (!slider) return
    const el = slider.closest<HTMLElement>('[data-wheel-zone]') ?? slider
    const stepper = createWheelStepper()
    const notBounce = createBounceFilter()
    /** The value the wheel last set: the new value may not have come back through the props yet. */
    let pending: number | undefined
    let pendingAt = Number.NEGATIVE_INFINITY
    let commitTimer: ReturnType<typeof setTimeout> | undefined
    let commitValue: number | undefined

    const commit = (): void => {
      commitTimer = undefined
      if (commitValue !== undefined) latest.current.onCommit?.(commitValue)
      commitValue = undefined
    }

    const onWheel = (e: WheelEvent): void => {
      const o = latest.current
      if (o.disabled || o.value === undefined) return
      const owner = gesture.owner
      if (!(owner instanceof Node) || !el.contains(owner)) return
      e.preventDefault()
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
      const delta = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? -e.deltaY : e.deltaX) * scale
      if (!notBounce(delta, e.timeStamp)) return
      const steps = stepper(delta)
      if (steps === 0) return
      const base = pending !== undefined && e.timeStamp - pendingAt < GESTURE_GAP_MS ? pending : o.value
      const next = snapToStep(base + steps * wheelAmount(o.min, o.max, o.step), o.min, o.max, o.step)
      pendingAt = e.timeStamp
      if (next === base) return
      pending = next
      o.onChange?.(next)
      commitValue = next
      if (commitTimer) clearTimeout(commitTimer)
      commitTimer = setTimeout(commit, COMMIT_DELAY_MS)
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      // Leaving the page right after a turn still saves it.
      if (commitTimer) {
        clearTimeout(commitTimer)
        commit()
      }
    }
  }, [ref])
}
