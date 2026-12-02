import type { IpcChannel, IpcEventName, IpcEvents, IpcInput, IpcOutputs, IpcResult } from '@shared/ipc'

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly params?: Record<string, string | number>
  ) {
    super(code)
  }
}

type Args<C extends IpcChannel> = [IpcInput<C>] extends [undefined] ? [] : [input: IpcInput<C>]

/** Typed call into the main process. Throws ApiError with a translatable code on failure. */
export async function call<C extends IpcChannel>(channel: C, ...args: Args<C>): Promise<IpcOutputs[C]> {
  const result = (await window.api.invoke(channel, args[0])) as IpcResult<IpcOutputs[C]>
  if (!result.ok) throw new ApiError(result.error.code, result.error.params)
  return result.data
}

export function subscribe<E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void): () => void {
  return window.api.on(event, (payload) => listener(payload as IpcEvents[E]))
}
