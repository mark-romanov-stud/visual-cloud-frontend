import { createTheme } from '@mui/material'

export const theme = createTheme({
  palette: {
    mode: 'dark',
    background: { default: '#151515', paper: '#1d1d1d' },
    primary: { main: '#ededed', contrastText: '#171717' },
    text: { primary: '#e8e8e8', secondary: '#ababab' },
    divider: '#353535',
    success: { main: '#a1cfb1' }, error: { main: '#f1a3a8' },
    warning: { main: '#e7c485' }, info: { main: '#a8c9ee' },
  },
  typography: {
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    fontSize: 13,
    button: { textTransform: 'none', fontWeight: 650 },
  },
  shape: { borderRadius: 8 },
  components: {
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: { minHeight: 32 } } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
  },
})
