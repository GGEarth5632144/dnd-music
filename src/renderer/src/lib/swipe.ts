import { useEffect, useRef, useState, type DragEvent, type PointerEvent, type RefObject, type WheelEvent } from 'react'

/** How far a row must be swiped before letting go does the action. */
export const SWIPE_COMMIT_PX = 72
/** Past the commit point the row follows the finger more and more slowly, up to this far. */
const SWIPE_MAX_PX = 150
/** A sideways move this long, mostly sideways, starts a touch or pen swipe. */
const TOUCH_START_PX = 8
/** A touchpad swipe has ended when no wheel event came for this long. */
const WHEEL_END_MS = 140
/** The touchpad keeps sending a fling after the fingers lift; it is swallowed so one swipe never acts twice. */
const WHEEL_COOLDOWN_MS = 250

function rubberBand(dx: number, allowed: boolean): number {
  const abs = Math.abs(dx)
  // A direction with no action only gives a little, to show the row is swipeable but not that way.
  if (!allowed) return Math.sign(dx) * Math.min(abs * 0.25, 20)
  const eased = abs <= SWIPE_COMMIT_PX ? abs : SWIPE_COMMIT_PX + (abs - SWIPE_COMMIT_PX) * 0.4
  return Math.sign(dx) * Math.min(eased, SWIPE_MAX_PX)
}

export interface Swipe {
  /** How far the row is moved right now (positive = to the right). */
  offset: number
  /** The finger is still down: no easing, the row follows it exactly. */
  dragging: boolean
  handlers: {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void
    onPointerMove: (e: PointerEvent<HTMLElement>) => void
    onPointerUp: (e: PointerEvent<HTMLElement>) => void
    onPointerCancel: (e: PointerEvent<HTMLElement>) => void
    onWheel: (e: WheelEvent<HTMLElement>) => void
  }
  /**
   * Call first thing in the row's onDragStart. A mouse drag that starts mostly sideways becomes a swipe (the
   * native drag is cancelled and true is returned); one that starts up or down stays a drag onto a tab.
   */
  claimDrag: (e: DragEvent<HTMLElement>) => boolean
}

/**
 * Swipe a row sideways, like Spotify: right does `onRight`, left does `onLeft`. Works with a mouse (drag
 * sideways), a touch screen or pen, and a touchpad (two-finger swipe). Leave an action out to block that way.
 */
export function useSwipe(ref: RefObject<HTMLElement | null>, actions: { onRight?: () => void; onLeft?: () => void }): Swipe {
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const latest = useRef(actions)
  latest.current = actions
  const s = useRef({
    pointerId: -1,
    pointerType: '',
    startX: 0,
    startY: 0,
    /** The latest pointer position: dragstart reports where the press began, not where the pointer is now. */
    lastX: 0,
    lastY: 0,
    swiping: false,
    wheel: false,
    wheelOffset: 0,
    wheelTimer: 0 as ReturnType<typeof setTimeout> | 0,
    cooldownUntil: 0
  })

  useEffect(() => () => void (s.current.wheelTimer && clearTimeout(s.current.wheelTimer)), [])

  const bend = (dx: number): number => rubberBand(dx, dx > 0 ? !!latest.current.onRight : !!latest.current.onLeft)

  const finish = (raw: number, commit: boolean): void => {
    const moved = bend(raw)
    setDragging(false)
    setOffset(0)
    if (!commit) return
    if (moved >= SWIPE_COMMIT_PX) latest.current.onRight?.()
    else if (moved <= -SWIPE_COMMIT_PX) latest.current.onLeft?.()
  }

  const begin = (): void => {
    const state = s.current
    state.swiping = true
    setDragging(true)
    try {
      // Keep receiving the moves when the pointer leaves the row.
      ref.current?.setPointerCapture(state.pointerId)
    } catch {
      // The pointer is already gone; the swipe ends on the next up or cancel.
    }
  }

  const endPointer = (e: PointerEvent<HTMLElement>, commit: boolean): void => {
    const state = s.current
    if (e.pointerId !== state.pointerId) return
    state.pointerId = -1
    if (!state.swiping) return
    state.swiping = false
    finish(e.clientX - state.startX, commit)
  }

  return {
    offset,
    dragging,
    handlers: {
      onPointerDown: (e) => {
        const state = s.current
        if (e.button !== 0 || state.swiping) return
        // Buttons, switches and fields inside the row keep their own clicks and drags.
        if ((e.target as Element).closest('button, a, input, [role="switch"], [role="slider"]')) return
        state.pointerId = e.pointerId
        state.pointerType = e.pointerType
        state.startX = e.clientX
        state.startY = e.clientY
        state.lastX = e.clientX
        state.lastY = e.clientY
      },
      onPointerMove: (e) => {
        const state = s.current
        if (e.pointerId !== state.pointerId) return
        state.lastX = e.clientX
        state.lastY = e.clientY
        const dx = e.clientX - state.startX
        if (!state.swiping) {
          // A mouse decides in dragstart, which comes first; touch and pen decide here.
          const dy = e.clientY - state.startY
          if (state.pointerType === 'mouse' || Math.abs(dx) < TOUCH_START_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return
          begin()
        }
        setOffset(bend(dx))
      },
      onPointerUp: (e) => endPointer(e, true),
      onPointerCancel: (e) => endPointer(e, false),
      onWheel: (e) => {
        const state = s.current
        const now = performance.now()
        if (!state.wheel) {
          if (now < state.cooldownUntil) {
            // The fling of the last swipe: keep swallowing until it stops.
            state.cooldownUntil = now + WHEEL_COOLDOWN_MS
            return
          }
          if (Math.abs(e.deltaX) < 2 || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return
          state.wheel = true
          state.wheelOffset = 0
          setDragging(true)
        }
        // Two fingers moving right scroll the view left (negative deltaX); the row follows the fingers.
        const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
        state.wheelOffset -= e.deltaX * scale
        setOffset(bend(state.wheelOffset))
        if (state.wheelTimer) clearTimeout(state.wheelTimer)
        state.wheelTimer = setTimeout(() => {
          state.wheelTimer = 0
          state.wheel = false
          state.cooldownUntil = performance.now() + WHEEL_COOLDOWN_MS
          finish(state.wheelOffset, true)
        }, WHEEL_END_MS)
      }
    },
    claimDrag: (e) => {
      const state = s.current
      if (state.pointerId === -1) return false
      const dx = state.lastX - state.startX
      const dy = state.lastY - state.startY
      if (Math.abs(dx) <= Math.abs(dy)) return false
      e.preventDefault()
      begin()
      setOffset(bend(dx))
      return true
    }
  }
}
