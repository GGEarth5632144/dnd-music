import { useStore } from './store'

/** Local headphone preview: plays a library track only on this computer, never into Discord. */
const audio = new Audio()
audio.preload = 'auto'
audio.addEventListener('ended', () => useStore.getState().setPreviewTrackId(null))
audio.addEventListener('error', () => useStore.getState().setPreviewTrackId(null))

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }

export async function togglePreview(trackId: string): Promise<void> {
  const { previewTrackId, setPreviewTrackId, settings } = useStore.getState()
  if (previewTrackId === trackId) {
    stopPreview()
    return
  }
  audio.pause()
  audio.src = `media://track/${encodeURIComponent(trackId)}`
  const device = settings?.previewDeviceId ?? 'default'
  const sink = audio as SinkAudio
  if (sink.setSinkId) {
    try {
      await sink.setSinkId(device === 'default' ? '' : device)
    } catch {
      /* fall back to the default device */
    }
  }
  setPreviewTrackId(trackId)
  try {
    await audio.play()
  } catch {
    setPreviewTrackId(null)
  }
}

export function stopPreview(): void {
  audio.pause()
  audio.removeAttribute('src')
  audio.load()
  useStore.getState().setPreviewTrackId(null)
}
