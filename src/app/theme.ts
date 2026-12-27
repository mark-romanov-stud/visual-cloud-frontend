import { createTheme } from '@mui/material'

import type { ThemeMode } from '../shared/ui/theme-mode'

const palettes = {
  light: {
    background: { default: '#ffffff', paper: '#ffffff' },
    primary: { main: '#08794f', contrastText: '#ffffff' },
    text: { primary: '#1c1c1d', secondary: '#616166' },
    divider: '#e2e2e5',
    success: { main: '#08774c' }, error: { main: '#b32931' },
    warning: { main: '#805500' }, info: { main: '#245a9a' },
  },
  dark: {
    background: { default: '#171717', paper: '#1d1d1d' },
    primary: { main: '#54dba2', contrastText: '#0c251b' },
    text: { primary: '#f5f5f5', secondary: '#ababaf' },
    divider: '#414143',
    success: { main: '#57dba3' }, error: { main: '#ff9994' },
    warning: { main: '#e7c485' }, info: { main: '#a8c9ee' },
  },
} as const

export const themes = Object.fromEntries((['light', 'dark'] as const).map(mode => [mode, createTheme({
  palette: { mode, ...palettes[mode] },
  typography: {
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    fontSize: 13,
    button: { textTransform: 'none', fontWeight: 600 },
  },
  shape: { borderRadius: 12 },
  components: {
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: {
      minHeight: 36, '@media (pointer: coarse), (max-width: 689px)': { minHeight: 44, minWidth: 44 },
    } } },
    MuiIconButton: { styleOverrides: { root: {
      '@media (pointer: coarse), (max-width: 689px)': { minHeight: 44, minWidth: 44 },
    } } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
  },
})])) as Record<ThemeMode, ReturnType<typeof createTheme>>
