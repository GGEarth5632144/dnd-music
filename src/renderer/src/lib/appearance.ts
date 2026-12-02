import { useEffect, useState } from 'react'
import type { Appearance } from '@shared/types'

const darkQuery = (): MediaQueryList => window.matchMedia('(prefers-color-scheme: dark)')

function resolveTheme(theme: Appearance['theme']): 'dark' | 'light' {
  if (theme === 'system') return darkQuery().matches ? 'dark' : 'light'
  return theme
}

/**
 * Pushes every appearance setting onto <html>: theme class, accent/radius/density data attributes and the
 * root font size (which scales the whole UI because all spacing is in rem). styles.css does the rest.
 */
export function applyAppearance(appearance: Appearance): void {
  const root = document.documentElement
  root.classList.toggle('dark', resolveTheme(appearance.theme) === 'dark')
  root.style.colorScheme = resolveTheme(appearance.theme)
  root.dataset.accent = appearance.accent
  root.dataset.radius = appearance.radius
  root.dataset.density = appearance.density
  root.style.fontSize = `${16 * appearance.scale}px`
  if (appearance.reduceMotion) root.dataset.reduceMotion = ''
  else delete root.dataset.reduceMotion
}

/** Re-applies the theme when Windows switches between light and dark while "System" is chosen. */
export function useAppearance(appearance: Appearance | undefined): 'dark' | 'light' {
  const [resolved, setResolved] = useState<'dark' | 'light'>(() => resolveTheme(appearance?.theme ?? 'dark'))
  useEffect(() => {
    if (!appearance) return
    applyAppearance(appearance)
    setResolved(resolveTheme(appearance.theme))
    if (appearance.theme !== 'system') return
    const query = darkQuery()
    const onChange = (): void => {
      applyAppearance(appearance)
      setResolved(resolveTheme(appearance.theme))
    }
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [appearance])
  return resolved
}

/** Swatch colour shown in the accent picker (the dark-mode shade reads well on both themes). */
export const ACCENT_SWATCHES: Record<Appearance['accent'], string> = {
  blue: '#0a84ff',
  indigo: '#6e6cf0',
  purple: '#bf5af2',
  pink: '#ff375f',
  red: '#ff453a',
  orange: '#ff9f0a',
  yellow: '#ffd60a',
  green: '#30d158',
  teal: '#40c8e0',
  graphite: '#8e8e93'
}
