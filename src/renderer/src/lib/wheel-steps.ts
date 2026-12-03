/** The arithmetic of moving a slider with the wheel; no DOM here, so the tests can run it in Node. */
import { NOTCH_MIN_PX } from './wheel-bounce'

/** A touchpad moves a slider one step per this many pixels of scrolling. */
export const TOUCHPAD_STEP_PX = 40
/** Wheel events closer together than this are one gesture (one turn of the wheel, one touchpad swipe). */
export const GESTURE_GAP_MS = 300
/** Turns wheel movement (positive = turn it up) into whole steps: one per mouse notch, one per TOUCHPAD_STEP_PX. */
export function createWheelStepper(): (delta: number) => number {
  let rest = 0
  return (delta) => {
    if (Math.abs(delta) >= NOTCH_MIN_PX) {
      rest = 0
      return Math.sign(delta)
    }
    rest += delta
    // `|| 0` turns -0 into 0.
    const steps = Math.trunc(rest / TOUCHPAD_STEP_PX) || 0
    rest -= steps * TOUCHPAD_STEP_PX
    return steps
  }
}

/** How far one notch moves a slider: about a twentieth of its range, in whole steps of the slider. */
export function wheelAmount(min: number, max: number, step: number): number {
  return Math.max(step, Math.round((max - min) / 20 / step) * step)
}

function decimalsOf(value: number): number {
  return (String(Number(value.toFixed(6))).split('.')[1] ?? '').length
}

/** Snaps to the slider's steps and range, without float noise like 0.30000000000000004. */
export function snapToStep(value: number, min: number, max: number, step: number): number {
  const snapped = min + Math.round((value - min) / step) * step
  const decimals = Math.max(decimalsOf(step), decimalsOf(min))
  return Math.min(max, Math.max(min, Number(snapped.toFixed(decimals))))
}
