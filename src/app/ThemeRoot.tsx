import { CssBaseline, ThemeProvider } from '@mui/material'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { ThemeModeContext, type ThemeMode } from '../shared/ui/theme-mode'
import { themes } from './theme'
import { applyFoundationTokens } from './foundation-tokens'

const storageKey = 'vcp.theme'
function initialMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* Storage restrictions should not prevent sign-in. */ }
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export function ThemeRoot({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState(initialMode)
  useLayoutEffect(() => {
    applyFoundationTokens(document.documentElement, mode)
    document.documentElement.dataset.theme = mode
    try { localStorage.setItem(storageKey, mode) } catch { /* Optional preference. */ }
  }, [mode])
  return <ThemeModeContext.Provider value={{ mode, toggle: () => setMode(value => value === 'dark' ? 'light' : 'dark') }}>
    <ThemeProvider theme={themes[mode]}><CssBaseline />{children}</ThemeProvider>
  </ThemeModeContext.Provider>
}
