import './auth/mail-link'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { AppErrorBoundary } from './app/AppErrorBoundary'
import { ThemeRoot } from './app/ThemeRoot'
import './style.css'

const root = document.getElementById('root')
if (root) createRoot(root).render(<AppErrorBoundary><ThemeRoot><App /></ThemeRoot></AppErrorBoundary>)
