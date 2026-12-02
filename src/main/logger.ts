import log from 'electron-log/main'

log.initialize()
log.transports.file.maxSize = 5 * 1024 * 1024
log.transports.file.level = 'info'
log.transports.console.level = process.env.NODE_ENV === 'development' ? 'debug' : 'info'

/** Removes anything that looks like a Discord bot token before a message reaches the log. */
export function redact(value: string): string {
  return value.replace(/[\w-]{20,30}\.[\w-]{5,10}\.[\w-]{25,45}/g, '[redacted-token]')
}

export const logger = {
  debug: (...args: unknown[]) => log.debug(...args.map(safe)),
  info: (...args: unknown[]) => log.info(...args.map(safe)),
  warn: (...args: unknown[]) => log.warn(...args.map(safe)),
  error: (...args: unknown[]) => log.error(...args.map(safe))
}

function safe(arg: unknown): unknown {
  if (typeof arg === 'string') return redact(arg)
  if (arg instanceof Error) {
    const copy = new Error(redact(arg.message))
    copy.stack = arg.stack ? redact(arg.stack) : undefined
    return copy
  }
  return arg
}
