import { CssBaseline, ThemeProvider } from '@mui/material'
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { ThemeModeContext, type ThemeMode, type ThemePreference } from '../shared/ui/theme-mode'
import { themes } from './theme'
import { applyFoundationTokens } from './foundation-tokens'

const storageKey = 'vcp.theme'
const colorSchemeQuery = '(prefers-color-scheme: light)'
function initialPreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === 'system' || saved === 'light' || saved === 'dark') return saved
  } catch { /* Storage restrictions should not prevent sign-in. */ }
  return 'system'
}
function systemMode(): ThemeMode {
  return window.matchMedia(colorSchemeQuery).matches ? 'light' : 'dark'
}

export function ThemeRoot({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(initialPreference)
  const [system, setSystem] = useState(systemMode)
  const mode = preference === 'system' ? system : preference
  useEffect(() => {
    const query = window.matchMedia(colorSchemeQuery)
    const update = () => setSystem(query.matches ? 'light' : 'dark')
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  useLayoutEffect(() => {
    applyFoundationTokens(document.documentElement, mode)
    document.documentElement.dataset.theme = mode
  }, [mode])
  useEffect(() => {
    try { localStorage.setItem(storageKey, preference) } catch { /* Optional preference. */ }
  }, [preference])
  return <ThemeModeContext.Provider value={{ mode, preference, setPreference, toggle: () => setPreference(mode === 'dark' ? 'light' : 'dark') }}>
    <ThemeProvider theme={themes[mode]}><CssBaseline />{children}</ThemeProvider>
  </ThemeModeContext.Provider>
}
