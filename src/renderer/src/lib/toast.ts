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

export function showToast(t: Toast, action?: ToastAction): void {
  const message = codeText(t.code, t.params)
  const options = {
    duration: action ? 8000 : 5000,
    ...(action ? { action: { label: action.label, onClick: action.run } } : {})
  }
  if (t.level === 'error') toast.error(message, options)
  else if (t.level === 'success') toast.success(message, options)
  else toast(message, options)
}
