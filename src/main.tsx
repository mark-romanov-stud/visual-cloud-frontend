import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { ThemeRoot } from './app/ThemeRoot'
import './style.css'

const root = document.getElementById('root')
if (root) createRoot(root).render(<ThemeRoot><App /></ThemeRoot>)
