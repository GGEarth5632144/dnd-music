import { describe, expect, it } from 'vitest'
import { TOUCHPAD_STEP_PX, createWheelStepper, snapToStep, wheelAmount } from '../src/renderer/src/lib/wheel-steps'

describe('moving a slider with the wheel', () => {
  it('moves one step per mouse notch, whatever the notch size', () => {
    const steps = createWheelStepper()
    expect(steps(100)).toBe(1)
    expect(steps(120)).toBe(1)
    expect(steps(-100)).toBe(-1)
  })

  it('adds up the small steps of a touchpad', () => {
    const steps = createWheelStepper()
    const small = (TOUCHPAD_STEP_PX * 3) / 4
    // Four small moves cover three steps' worth of scrolling.
    expect([small, small, small, small].map(steps)).toEqual([0, 1, 1, 1])
    expect([-small, -small, -small, -small].map(steps)).toEqual([0, -1, -1, -1])
  })

  it('moves about a twentieth of the range per notch, in whole steps of the slider', () => {
    expect(wheelAmount(0, 100, 1)).toBe(5)
    expect(wheelAmount(2, 6, 1)).toBe(1)
    expect(wheelAmount(0.8, 1.3, 0.05)).toBe(0.05)
    expect(wheelAmount(0, 15, 0.5)).toBe(1)
  })

  it('snaps to the steps and range without float noise', () => {
    expect(snapToStep(0.8 + 0.05 + 0.05, 0.8, 1.3, 0.05)).toBe(0.9)
    expect(snapToStep(1.37, 0.8, 1.3, 0.05)).toBe(1.3)
    expect(snapToStep(-3, 0, 100, 1)).toBe(0)
    expect(snapToStep(2.3, 0, 10, 0.25)).toBe(2.25)
    expect(snapToStep(-7.4, -24, 0, 1)).toBe(-7)
  })
})
