import { Dialog, Popover, useMediaQuery, type DialogProps } from '@mui/material'
import type { ReactNode } from 'react'

interface AdaptivePanelProps {
  open: boolean
  onClose: () => void
  labelledBy: string
  children: ReactNode
  anchor?: HTMLElement | null
  maxWidth?: DialogProps['maxWidth']
  placement?: 'bottom' | 'side'
}

/** Same modal content and close contract across desktop anchored overlays,
 * ordinary desktop dialogs and narrow bottom sheets. MUI owns focus trapping
 * and restoration, Escape and backdrop dismissal. */
export function AdaptivePanel({ open, onClose, labelledBy, children, anchor, maxWidth = 'xs', placement = 'bottom' }: AdaptivePanelProps) {
  const mobile = useMediaQuery('(max-width: 689px)')
  if (!mobile && anchor) {
    const rect = anchor.getBoundingClientRect()
    const rightRoom = window.innerWidth - rect.right
    const leftRoom = rect.left
    const side = placement === 'side' && Math.max(leftRoom, rightRoom) >= 420 ? (rightRoom >= 420 ? 'right' : 'left') : null
    return <Popover open={open} anchorEl={anchor} onClose={onClose}
    anchorOrigin={side ? { vertical: 'center', horizontal: side } : { vertical: 'bottom', horizontal: 'right' }}
    transformOrigin={side ? { vertical: 'center', horizontal: side === 'right' ? 'left' : 'right' } : { vertical: 'top', horizontal: 'right' }}
    slotProps={{ paper: {
      className: 'shared-adaptive-panel shared-adaptive-panel--popover',
      role: 'dialog', 'aria-modal': true, 'aria-labelledby': labelledBy,
      sx: { width: 'min(420px, calc(100vw - 32px))', maxHeight: 'calc(100dvh - 32px)', borderRadius: '14px' },
    } }}>
    {children}
  </Popover>
  }
  return <Dialog open={open} onClose={onClose} fullWidth maxWidth={maxWidth} aria-labelledby={labelledBy}
    slotProps={{ paper: { className: `shared-adaptive-panel${mobile ? ' shared-adaptive-panel--sheet' : ''}`, sx: mobile ? {
      alignSelf: 'flex-end', margin: 0, borderRadius: '22px 22px 0 0',
      width: '100%', maxWidth: 'none', maxHeight: 'calc(100dvh - max(24px, env(safe-area-inset-top)))',
      paddingBottom: 'env(safe-area-inset-bottom)',
    } : {} } }}>
    {children}
  </Dialog>
}
