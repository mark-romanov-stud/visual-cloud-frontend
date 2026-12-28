import { createTheme } from '@mui/material'

import type { ThemeMode } from '../shared/ui/theme-mode'

import { foundationFontFamily, foundationTokens } from './foundation-tokens'

function palette(mode: ThemeMode) {
  const tokens = foundationTokens[mode]
  return {
    mode,
    background: { default: tokens['--canvas'], paper: tokens['--panel'] },
    primary: { main: tokens['--primary'], contrastText: tokens['--on-primary'] },
    text: { primary: tokens['--text'], secondary: tokens['--muted'] },
    divider: tokens['--line'],
    action: { hover: tokens['--hover'], selected: tokens['--selected'] },
    success: { main: tokens['--success'] }, error: { main: tokens['--danger'] },
    warning: { main: tokens['--warning'] }, info: { main: tokens['--info'] },
  }
}

export const themes = Object.fromEntries((['light', 'dark'] as const).map(mode => [mode, createTheme({
  palette: palette(mode),
  typography: {
    fontFamily: foundationFontFamily,
    h1: { fontSize: 'var(--heading-size)', fontWeight: 650, lineHeight: 1.24 },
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
    MuiMenuItem: { styleOverrides: { root: {
      '&:hover': { backgroundColor: 'var(--menu-hover)' },
      '&.Mui-selected, &.Mui-selected:hover, &.Mui-selected.Mui-focusVisible': { backgroundColor: 'var(--menu-selected)' },
      '&.Mui-focusVisible:not(.Mui-selected)': { backgroundColor: 'var(--menu-hover)' },
    } } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
  },
})])) as Record<ThemeMode, ReturnType<typeof createTheme>>
