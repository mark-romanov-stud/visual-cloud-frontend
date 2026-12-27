import { IconButton, Tooltip } from '@mui/material'
import { Moon, Sun } from 'lucide-react'
import { useThemeMode } from './theme-mode'

export function ThemeToggle() {
  const { mode, toggle } = useThemeMode()
  const label = mode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
  return <Tooltip title={label}>
    <IconButton aria-label={label} onClick={toggle} size="medium">
      {mode === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
    </IconButton>
  </Tooltip>
}
