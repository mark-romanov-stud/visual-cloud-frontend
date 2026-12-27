import { createContext, useContext } from 'react'
export type ThemeMode = 'light' | 'dark'

export const ThemeModeContext = createContext<{ mode: ThemeMode; toggle: () => void } | null>(null)
export function useThemeMode() {
  const context = useContext(ThemeModeContext)
  if (!context) throw new Error('ThemeRoot is required.')
  return context
}
