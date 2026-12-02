import { useTranslation } from 'react-i18next'
import { CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { cx } from '../lib/format'
import { useStore } from '../lib/store'

/** Codes prefixed with "ui." are UI strings; everything else is an error/status code under "codes.". */
export function useCodeText(): (code: string, params?: Record<string, string | number>) => string {
  const { t } = useTranslation()
  return (code, params) => {
    if (code.startsWith('ui.')) return t(code.slice(3), params ?? {})
    const key = `codes.${code}`
    const value = t(key, params ?? {})
    return value === key ? t('codes.generic') : value
  }
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  const text = useCodeText()
  return (
    <div className="pointer-events-none fixed right-4 bottom-24 z-[60] flex w-96 flex-col gap-2" aria-live="polite">
      {toasts.map((toast) => {
        const Icon = toast.level === 'error' ? TriangleAlert : toast.level === 'success' ? CircleCheck : Info
        return (
          <div
            key={toast.id}
            className={cx(
              'pointer-events-auto flex items-start gap-3 rounded-xl border bg-panel-2 px-4 py-3 text-sm shadow-xl',
              toast.level === 'error' ? 'border-danger/60' : toast.level === 'success' ? 'border-ok/60' : 'border-line'
            )}
          >
            <Icon
              className={cx(
                'mt-0.5 size-4 shrink-0',
                toast.level === 'error' ? 'text-danger' : toast.level === 'success' ? 'text-ok' : 'text-gold'
              )}
            />
            <p className="flex-1">{text(toast.code, toast.params)}</p>
            {toast.action && (
              <button
                type="button"
                className="font-semibold text-gold hover:text-gold-strong"
                onClick={() => {
                  toast.action?.run()
                  dismiss(toast.id)
                }}
              >
                {toast.action.label}
              </button>
            )}
            <button type="button" aria-label="dismiss" className="text-muted hover:text-text" onClick={() => dismiss(toast.id)}>
              <X className="size-4" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
