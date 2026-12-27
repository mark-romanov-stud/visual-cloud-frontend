import { Dialog, Popover, useMediaQuery, type DialogProps } from '@mui/material'
import type { ReactNode } from 'react'

interface AdaptivePanelProps {
  open: boolean
  onClose: () => void
  labelledBy: string
  children: ReactNode
  anchor?: HTMLElement | null
  maxWidth?: DialogProps['maxWidth']
}

/** Same modal content and close contract across desktop anchored overlays,
 * ordinary desktop dialogs and narrow bottom sheets. MUI owns focus trapping
 * and restoration, Escape and backdrop dismissal. */
export function AdaptivePanel({ open, onClose, labelledBy, children, anchor, maxWidth = 'xs' }: AdaptivePanelProps) {
  const mobile = useMediaQuery('(max-width: 689px)')
  if (!mobile && anchor) return <Popover open={open} anchorEl={anchor} onClose={onClose}
    anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
    transformOrigin={{ vertical: 'top', horizontal: 'right' }}
    slotProps={{ paper: {
      role: 'dialog', 'aria-modal': true, 'aria-labelledby': labelledBy,
      sx: { width: 'min(420px, calc(100vw - 32px))', maxHeight: 'calc(100dvh - 32px)', borderRadius: 3 },
    } }}>
    {children}
  </Popover>
  return <Dialog open={open} onClose={onClose} fullWidth maxWidth={maxWidth} aria-labelledby={labelledBy}
    slotProps={{ paper: { sx: mobile ? {
      alignSelf: 'flex-end', margin: 0, borderRadius: '18px 18px 0 0',
      width: '100%', maxWidth: 'none', maxHeight: 'calc(100dvh - 24px)',
      paddingBottom: 'env(safe-area-inset-bottom)',
    } : {} } }}>
    {children}
  </Dialog>
}
