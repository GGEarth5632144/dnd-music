import { describe, expect, it } from 'vitest'
import { BOUNCE_MS, createBounceFilter } from '../src/renderer/src/lib/wheel-bounce'

describe('wheel bounce filter', () => {
  it('drops a stray notch the other way right after the wheel turned one way', () => {
    const keep = createBounceFilter()
    expect(keep(100, 0)).toBe(true)
    expect(keep(-100, 40)).toBe(false)
    expect(keep(100, 80)).toBe(true)
    // At the end of a row: forward notches do nothing, the stray backward ones are the only thing that would show.
    expect(keep(-100, 120)).toBe(false)
  })

  it('lets a real turn back through once the wheel paused for a moment', () => {
    const keep = createBounceFilter()
    expect(keep(100, 0)).toBe(true)
    expect(keep(-100, 60)).toBe(false)
    // Dropped steps do not restart the wait, so turning back is held for at most BOUNCE_MS.
    expect(keep(-100, 120)).toBe(false)
    expect(keep(-100, BOUNCE_MS + 1)).toBe(true)
    expect(keep(-100, BOUNCE_MS + 30)).toBe(true)
  })

  it('leaves the small steps of a touchpad alone, even when they change direction quickly', () => {
    const keep = createBounceFilter()
    expect(keep(12, 0)).toBe(true)
    expect(keep(-8, 16)).toBe(true)
    expect(keep(6, 32)).toBe(true)
  })

  it('keeps every notch that goes the same way', () => {
    const keep = createBounceFilter()
    for (let i = 0; i < 10; i++) expect(keep(100, i * 10)).toBe(true)
  })
})
