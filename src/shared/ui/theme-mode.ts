import { createContext, useContext } from 'react'
export type ThemeMode = 'light' | 'dark'
export type ThemePreference = ThemeMode | 'system'

export const ThemeModeContext = createContext<{
  mode: ThemeMode; preference: ThemePreference; setPreference: (preference: ThemePreference) => void
  setPreviewPreference: (preference: ThemePreference | null) => void; toggle: () => void
} | null>(null)
export function useThemeMode() {
  const context = useContext(ThemeModeContext)
  if (!context) throw new Error('ThemeRoot is required.')
  return context
}
