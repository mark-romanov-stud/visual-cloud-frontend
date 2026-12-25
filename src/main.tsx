import { createRoot } from 'react-dom/client'
import { CssBaseline, ThemeProvider } from '@mui/material'
import { App } from './app/App'
import { theme } from './app/theme'
import './style.css'

const root = document.getElementById('root')
if (root) createRoot(root).render(<ThemeProvider theme={theme}><CssBaseline /><App /></ThemeProvider>)
