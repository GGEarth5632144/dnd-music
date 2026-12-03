import { toast } from 'sonner'
import type { Toast } from '@shared/types'
import i18n from './i18n'

/** Codes prefixed with "ui." are UI strings; everything else is an error/status code under "codes.". */
export function codeText(code: string, params?: Record<string, string | number>): string {
  if (code.startsWith('ui.')) return i18n.t(code.slice(3), params ?? {}) as string
  const key = `codes.${code}`
  const value = i18n.t(key, params ?? {}) as string
  return value === key ? (i18n.t('codes.generic') as string) : value
}

export interface ToastAction {
  label: string
  run: () => void
}

/**
 * How long a toast stays, in ms. Short: the DM has seen it and should not have to close it. An error stays a little
 * longer to be read, and one with a button (like Undo) longer still so there is time to press it. Hovering a
 * toast keeps it open.
 */
const TOAST_MS = { plain: 2500, error: 4000, action: 5000 }

export function showToast(t: Toast, action?: ToastAction): void {
  const message = codeText(t.code, t.params)
  const options = {
    duration: action ? TOAST_MS.action : t.level === 'error' ? TOAST_MS.error : TOAST_MS.plain,
    ...(action ? { action: { label: action.label, onClick: action.run } } : {})
  }
  if (t.level === 'error') toast.error(message, options)
  else if (t.level === 'success') toast.success(message, options)
  else toast(message, options)
}
