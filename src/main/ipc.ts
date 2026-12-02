import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { ipcSchemas, type IpcChannel, type IpcOutputs, type IpcParsed, type IpcResult } from '@shared/ipc'
import { isAppError } from './errors'
import { logger } from './logger'

export type IpcHandlers = {
  [C in IpcChannel]: (input: IpcParsed<C>, event: IpcMainInvokeEvent) => Promise<IpcOutputs[C]> | IpcOutputs[C]
}

/** Only our own renderer (dev server or packaged file) may call the main process. */
function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const url = event.senderFrame?.url ?? ''
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl && url.startsWith(devUrl)) return true
  return url.startsWith('file://')
}

export function registerIpc(handlers: IpcHandlers): void {
  for (const channel of Object.keys(ipcSchemas) as IpcChannel[]) {
    ipcMain.handle(channel, async (event, raw: unknown): Promise<IpcResult<unknown>> => {
      if (!isTrustedSender(event)) return { ok: false, error: { code: 'ipc.untrusted' } }
      const parsed = ipcSchemas[channel].safeParse(raw)
      if (!parsed.success) {
        logger.warn(`Rejected invalid input for ${channel}`, parsed.error.issues)
        return { ok: false, error: { code: 'ipc.invalidInput' } }
      }
      try {
        const handler = handlers[channel] as (input: unknown, event: IpcMainInvokeEvent) => unknown
        return { ok: true, data: await handler(parsed.data, event) }
      } catch (error) {
        if (isAppError(error)) return { ok: false, error: { code: error.code, params: error.params } }
        logger.error(`IPC ${channel} failed`, error)
        return { ok: false, error: { code: 'generic' } }
      }
    })
  }
}
