import { describe, expect, it, vi } from 'vitest'
import { FRAME_SAMPLES } from '../src/main/audio/constants'
import { Layer, MixCore, type LayerEndReason } from '../src/main/audio/mix-core'
import { ConstantSource, FULL_VOLUME, peak, sampleAt } from './helpers'

describe('MixCore', () => {
  it('outputs silence when there are no layers', () => {
    const core = new MixCore(FULL_VOLUME)
    expect(peak(core.mixFrame())).toBe(0)
  })

  it('passes a single full-gain layer through unchanged', () => {
    const core = new MixCore(FULL_VOLUME)
    core.add(new Layer('a', 'music', new ConstantSource(0.5), 1, 0))
    const frame = core.mixFrame()
    expect(sampleAt(frame, 0)).toBeCloseTo(0.5, 2)
    expect(sampleAt(frame, FRAME_SAMPLES - 1)).toBeCloseTo(0.5, 2)
  })

  it('applies bus and master volume', () => {
    const core = new MixCore({ master: 0.5, music: 0.5, ambience: 1, sfx: 1 })
    core.add(new Layer('a', 'music', new ConstantSource(0.8), 1, 0))
    expect(sampleAt(core.mixFrame(), 10)).toBeCloseTo(0.2, 2)
  })

  it('fades in smoothly over the requested time', () => {
    const core = new MixCore(FULL_VOLUME)
    core.add(new Layer('a', 'music', new ConstantSource(0.5), 1, 100)) // 100 ms = 5 frames
    const first = core.mixFrame()
    expect(sampleAt(first, 0)).toBeLessThan(0.01)
    for (let i = 0; i < 5; i++) core.mixFrame()
    expect(sampleAt(core.mixFrame(), 0)).toBeCloseTo(0.5, 2)
  })

  it('keeps constant power through an equal-power crossfade', () => {
    const fadeIn = new Layer('in', 'music', new ConstantSource(1), 1, 200)
    const fadeOut = new Layer('out', 'music', new ConstantSource(1), 1, 0)
    fadeOut.stop(200)
    let minPower = Infinity
    let maxPower = 0
    for (let i = 0; i < 48 * 200; i++) {
      const a = fadeIn.nextAmplitude()
      const b = fadeOut.nextAmplitude()
      const power = a * a + b * b
      minPower = Math.min(minPower, power)
      maxPower = Math.max(maxPower, power)
    }
    expect(minPower).toBeGreaterThan(0.99)
    expect(maxPower).toBeLessThan(1.01)
  })

  it('removes a stopped layer after its fade and destroys the source', () => {
    const ended = vi.fn<(layer: Layer, reason: LayerEndReason) => void>()
    const core = new MixCore(FULL_VOLUME, { onLayerEnded: ended })
    const source = new ConstantSource(0.5)
    const layer = new Layer('a', 'music', source, 1, 0)
    core.add(layer)
    layer.stop(60) // 3 frames
    for (let i = 0; i < 4; i++) core.mixFrame()
    expect(core.layerCount).toBe(0)
    expect(source.destroyed).toBe(true)
    expect(ended).toHaveBeenCalledWith(layer, 'stopped')
  })

  it('reports a finished source', () => {
    const ended = vi.fn<(layer: Layer, reason: LayerEndReason) => void>()
    const core = new MixCore(FULL_VOLUME, { onLayerEnded: ended })
    const layer = new Layer('a', 'sfx', new ConstantSource(0.5, 3), 1, 0)
    core.add(layer)
    for (let i = 0; i < 5; i++) core.mixFrame()
    expect(ended).toHaveBeenCalledWith(layer, 'finished')
    expect(layer.positionMs).toBe(60)
  })

  it('never clips when loud layers stack up', () => {
    const core = new MixCore(FULL_VOLUME)
    core.add(new Layer('a', 'music', new ConstantSource(0.9), 1, 0))
    core.add(new Layer('b', 'ambience', new ConstantSource(0.9), 1, 0))
    core.add(new Layer('c', 'sfx', new ConstantSource(0.9), 1, 0))
    for (let i = 0; i < 20; i++) expect(peak(core.mixFrame())).toBeLessThanOrEqual(0.99)
  })

  it('smooths volume changes instead of jumping', () => {
    const core = new MixCore(FULL_VOLUME)
    core.add(new Layer('a', 'music', new ConstantSource(0.5), 1, 0))
    core.mixFrame()
    core.setVolume('music', 0)
    const frame = core.mixFrame()
    // After one frame the bus has moved at most 0.25, so the signal is still clearly audible.
    expect(sampleAt(frame, FRAME_SAMPLES - 1)).toBeGreaterThan(0.3)
    for (let i = 0; i < 5; i++) core.mixFrame()
    expect(peak(core.mixFrame())).toBe(0)
  })

  it('removeWhere drops layers immediately without end events', () => {
    const ended = vi.fn()
    const core = new MixCore(FULL_VOLUME, { onLayerEnded: ended })
    const source = new ConstantSource(0.5)
    core.add(new Layer('a', 'music', source, 1, 0))
    core.removeWhere(() => true)
    expect(core.layerCount).toBe(0)
    expect(source.destroyed).toBe(true)
    expect(ended).not.toHaveBeenCalled()
  })
})
