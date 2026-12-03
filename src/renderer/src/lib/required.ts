import { useState } from 'react'

export interface Required {
  /** True for a field that is missing, once the DM has pressed Save; use it for aria-invalid / data-invalid. */
  mark: (missing: boolean) => boolean
  /**
   * Call first in a save handler with whether everything is filled. When something is missing it returns false,
   * lights up every missing field in red and moves to the first one.
   */
  check: (ok: boolean) => boolean
}

/**
 * Save buttons stay clickable. A greyed-out Save does not say what is wrong, so instead pressing Save with
 * something required still empty marks those fields red and brings the first one into view. A mark goes away as
 * soon as its field is filled.
 */
export function useRequired(): Required {
  const [tried, setTried] = useState(false)
  return {
    mark: (missing) => tried && missing,
    check: (ok) => {
      if (ok) return true
      setTried(true)
      // Wait for the marks to be drawn, then go to the first one.
      requestAnimationFrame(() => {
        const first = document.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')
        if (!first) return
        first.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        const target = first.matches('input, textarea, button') ? first : first.querySelector<HTMLElement>('input, textarea, button')
        target?.focus({ preventScroll: true })
      })
      return false
    }
  }
}
