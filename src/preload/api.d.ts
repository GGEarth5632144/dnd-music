import type { IpcResult } from '../shared/ipc'

export interface PreloadApi {
  invoke(channel: string, input?: unknown): Promise<IpcResult<unknown>>
  on(event: string, listener: (payload: unknown) => void): () => void
  pathForFile(file: File): string
}

declare global {
  interface Window {
    api: PreloadApi
  }
}
