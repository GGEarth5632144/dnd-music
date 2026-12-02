import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  redact: (s: string) => s
}))

import { FfmpegSource, liveSourceCount } from '../src/main/audio/ffmpeg-source'
import { Layer, MixCore } from '../src/main/audio/mix-core'
import { FULL_VOLUME, peak } from './helpers'

const pack = join(__dirname, '..', 'resources', 'default-library')

async function drain(source: FfmpegSource, maxMs = 15_000): Promise<number> {
  let frames = 0
  const start = Date.now()
  while (!source.finished && Date.now() - start < maxMs) {
    const frame = source.readFrame()
    if (frame) frames++
    else await new Promise((r) => setTimeout(r, 5))
  }
  return frames
}

describe('FfmpegSource (real ffmpeg)', () => {
  it('decodes a bundled SFX into the right number of 20 ms frames', async () => {
    const source = new FfmpegSource({ file: join(pack, 'sfx', 'cave-in.ogg') }, false)
    const frames = await drain(source)
    // cave-in.ogg is about 4 s long: 200 frames give or take encoder padding.
    expect(frames).toBeGreaterThan(190)
    expect(frames).toBeLessThan(210)
    source.destroy()
  })

  it('loops forever when asked and stops cleanly on destroy', async () => {
    const source = new FfmpegSource({ file: join(pack, 'sfx', 'coins.ogg') }, true)
    let frames = 0
    const start = Date.now()
    while (frames < 150 && Date.now() - start < 15_000) {
      if (source.readFrame()) frames++
      else await new Promise((r) => setTimeout(r, 5))
    }
    expect(frames).toBe(150) // coins.ogg is under 1 s, so 3 s of audio proves it looped
    expect(source.finished).toBe(false)
    source.destroy()
    expect(source.finished).toBe(true)
    await new Promise((r) => setTimeout(r, 300))
    expect(liveSourceCount()).toBe(0)
  })

  it('mixes real decoded audio into an audible, unclipped frame stream', async () => {
    const core = new MixCore(FULL_VOLUME)
    core.add(new Layer('rain', 'ambience', new FfmpegSource({ file: join(pack, 'ambience', 'rain.ogg') }, true), 1, 0))
    core.add(new Layer('thunder', 'sfx', new FfmpegSource({ file: join(pack, 'sfx', 'fireball.ogg') }, false), 2, 0))
    await new Promise((r) => setTimeout(r, 800)) // let ffmpeg fill its buffers
    let loudest = 0
    for (let i = 0; i < 50; i++) loudest = Math.max(loudest, peak(core.mixFrame()))
    expect(loudest).toBeGreaterThan(0.01)
    expect(loudest).toBeLessThanOrEqual(0.99)
    core.removeWhere(() => true)
  })

  it('reports failure for a missing file instead of hanging', async () => {
    const source = new FfmpegSource({ file: join(pack, 'does-not-exist.ogg') }, false)
    const frames = await drain(source, 10_000)
    expect(frames).toBe(0)
    expect(source.finished).toBe(true)
  })
})
