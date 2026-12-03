import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  redact: (s: string) => s
}))

import { VoiceConnectionDisconnectReason } from '@discordjs/voice'
import { EVENT_CHANNELS, INVOKE_CHANNELS } from '../src/shared/channels'
import { ipcSchemas } from '../src/shared/ipc'
import { normalizationGain, parseIntegratedLoudness, parseProbe } from '../src/main/ffmpeg'
import { isSupportedAudio, titleFromFileName } from '../src/main/library/importer'
import { inviteUrl } from '../src/main/discord/rest'
import { classifyDisconnect } from '../src/main/discord/voice'
import { shuffle } from '../src/main/playback'

describe('ffmpeg output parsing', () => {
  it('reads duration and audio stream presence', () => {
    const stderr = `Input #0, mp3, from 'song.mp3':
  Duration: 00:03:12.34, start: 0.025057, bitrate: 320 kb/s
  Stream #0:0: Audio: mp3, 44100 Hz, stereo, fltp, 320 kb/s
  Stream #0:1: Video: mjpeg (Baseline), yuvj420p, 500x500 (attached pic)`
    expect(parseProbe(stderr)).toMatchObject({ durationMs: 192_340, hasAudio: true })
  })

  it('detects files without audio', () => {
    expect(parseProbe('Duration: 00:00:05.00\n  Stream #0:0: Video: h264').hasAudio).toBe(false)
  })

  it('reads integrated loudness from the ebur128 summary', () => {
    const stderr = `[Parsed_ebur128_0 @ 0x0] Summary:\n\n  Integrated loudness:\n    I:         -23.4 LUFS\n    Threshold: -33.6 LUFS`
    expect(parseIntegratedLoudness(stderr)).toBe(-23.4)
    expect(parseIntegratedLoudness('no summary')).toBeNull()
    expect(parseIntegratedLoudness('Integrated loudness:\n I: -70.0 LUFS')).toBeNull()
  })

  it('clamps normalization gain', () => {
    expect(normalizationGain(-23.4)).toBe(5.4)
    expect(normalizationGain(-50)).toBe(12)
    expect(normalizationGain(0)).toBe(-12)
    expect(normalizationGain(null)).toBe(0)
  })
})

describe('voice disconnect handling', () => {
  it('treats close code 4014 as kick-or-move', () => {
    expect(classifyDisconnect(VoiceConnectionDisconnectReason.WebSocketClose, 4014, 0)).toBe('wait-for-move')
  })
  it('rejoins after other disconnects a limited number of times', () => {
    expect(classifyDisconnect(VoiceConnectionDisconnectReason.WebSocketClose, 4006, 0)).toBe('rejoin')
    expect(classifyDisconnect(VoiceConnectionDisconnectReason.AdapterUnavailable, null, 4)).toBe('rejoin')
    expect(classifyDisconnect(VoiceConnectionDisconnectReason.AdapterUnavailable, null, 5)).toBe('give-up')
  })
})

describe('helpers', () => {
  it('shuffle returns a permutation', () => {
    const items = Array.from({ length: 50 }, (_, i) => i)
    const out = shuffle(items)
    expect(out).toHaveLength(50)
    expect([...out].sort((a, b) => a - b)).toEqual(items)
  })

  it('accepts only supported audio extensions', () => {
    expect(isSupportedAudio('C:\\Music\\Tavern.MP3')).toBe(true)
    expect(isSupportedAudio('song.flac')).toBe(true)
    expect(isSupportedAudio('cover.jpg')).toBe(false)
    expect(isSupportedAudio('notes.txt')).toBe(false)
  })

  it('builds readable titles from file names', () => {
    expect(titleFromFileName('C:\\Music\\dark_forest__theme.mp3')).toBe('dark forest theme')
    expect(titleFromFileName('/x/เพลงโรงเตี๊ยม.ogg')).toBe('เพลงโรงเตี๊ยม')
  })

  it('creates an invite link with exactly View Channel, Connect and Speak', () => {
    const url = new URL(inviteUrl('123'))
    expect(url.searchParams.get('client_id')).toBe('123')
    expect(url.searchParams.get('permissions')).toBe('3146752')
    expect(url.searchParams.get('scope')).toBe('bot applications.commands')
  })
})

describe('IPC contract', () => {
  it('preload allowlist matches the schema channels exactly', () => {
    expect([...INVOKE_CHANNELS].sort()).toEqual(Object.keys(ipcSchemas).sort())
  })
  it('lists every event channel once', () => {
    expect(new Set(EVENT_CHANNELS).size).toBe(EVENT_CHANNELS.length)
  })
  it('rejects malformed input', () => {
    expect(ipcSchemas['playback.setVolume'].safeParse({ bus: 'master', value: 2 }).success).toBe(false)
    expect(ipcSchemas['tabs.create'].safeParse({ name: '   ', icon: 'x', color: '#fff' }).success).toBe(false)
    expect(ipcSchemas['app.openExternal'].safeParse({ url: 'not a url' }).success).toBe(false)
  })
})

describe('decoder arguments', () => {
  it('seeks the input itself when a song starts part-way', async () => {
    const { buildDecoderArgs } = await import('../src/main/audio/ffmpeg-source')
    const args = buildDecoderArgs({ file: 'song.mp3', startMs: 61_500 }, false)
    expect(args.slice(args.indexOf('-ss'), args.indexOf('-ss') + 4)).toEqual(['-ss', '61.500', '-i', 'song.mp3'])
    expect(buildDecoderArgs({ file: 'song.mp3' }, false)).not.toContain('-ss')
    expect(buildDecoderArgs({ file: 'song.mp3', startMs: 0 }, true)).not.toContain('-ss')
  })
})
