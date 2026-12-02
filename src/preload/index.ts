import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { EVENT_CHANNELS, INVOKE_CHANNELS } from '../shared/channels'

const invokeAllowed = new Set<string>(INVOKE_CHANNELS)
const eventsAllowed = new Set<string>(EVENT_CHANNELS)

contextBridge.exposeInMainWorld('api', {
  invoke(channel: string, input?: unknown): Promise<unknown> {
    if (!invokeAllowed.has(channel)) return Promise.reject(new Error(`Blocked channel ${channel}`))
    return ipcRenderer.invoke(channel, input)
  },
  on(event: string, listener: (payload: unknown) => void): () => void {
    if (!eventsAllowed.has(event)) throw new Error(`Blocked event ${event}`)
    const wrapped = (_event: IpcRendererEvent, payload: unknown): void => listener(payload)
    ipcRenderer.on(event, wrapped)
    return () => ipcRenderer.removeListener(event, wrapped)
  },
  /** Absolute path of a file dropped onto the window (File.path no longer exists in Electron). */
  pathForFile(file: File): string {
    return webUtils.getPathForFile(file)
  }
})
