import { useState, type MouseEvent } from 'react'
import { ChevronLeft, ChartNoAxesColumnIncreasing, History, List, LogOut, Pin, UserRound } from 'lucide-react'
import { DialogActions, DialogContent, DialogTitle, Button, Menu, MenuItem } from '@mui/material'
import type { Session } from '../auth/session'
import { Brand, AdaptivePanel, ModeBadge } from '../shared/ui'
import { Link } from './Link'
import { ThemeToggle } from '../shared/ui/ThemeToggle'
import { isMock } from '../api'
import { routeAvailability } from './routes'

export function WorkspaceNavigation({ session, focused, collapsed, toggle, research, history, signingOut, logout }: {
  session: Session; focused: boolean; collapsed: boolean; toggle: () => void
  research: boolean; history: boolean; signingOut: boolean; logout: () => void
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [profile, setProfile] = useState(false)
  const open = Boolean(anchor)
  const closeMenu = () => setAnchor(null)
  const openMenu = (event: MouseEvent<HTMLButtonElement>) => setAnchor(event.currentTarget)
  return <aside className={focused ? "sidebar sidebar--focused" : "sidebar"}>
    <div className="navigation-brand"><Brand iconOnly={collapsed || focused} /></div>
    <nav aria-label="Workspace">
      <Link to="/workflows" current={!research && !history} className="workspace-link" label="My workflows">
        <List size={20} aria-hidden="true" /><span className="nav-label">Workflows</span>
      </Link>
      <button type="button" className="workspace-link workspace-disabled" aria-disabled="true" title="Pinned — not available yet">
        <Pin size={20} aria-hidden="true" /><span className="nav-label">Pinned</span>
      </button>
      {routeAvailability.history && <Link to="/history" current={history} className="workspace-link" label="History">
        <History size={20} aria-hidden="true" /><span className="nav-label">History</span>
      </Link>}
      {routeAvailability.research && <Link to="/research" current={research} className="workspace-link" label="Research">
        <ChartNoAxesColumnIncreasing size={20} aria-hidden="true" /><span className="nav-label">Research</span>
      </Link>}
    </nav>
    {focused && <div className="focus-tools">{isMock && <ModeBadge />}<ThemeToggle /></div>}
    <div className="account">
      <button className="workspace-link account-trigger" type="button" aria-label="Profile" title="Profile"
        aria-haspopup="menu" aria-expanded={open} onClick={openMenu}>
        <span className="avatar" aria-hidden="true">{session.user.username.slice(0, 1).toUpperCase()}</span>
        <span className="nav-label account-name" title={session.user.username}>{session.user.username}</span>
        <span className="mobile-profile-label" aria-hidden="true">Profile</span>
      </button>
      <Menu anchorEl={anchor} open={open} onClose={closeMenu} anchorOrigin={{ vertical: focused ? 'bottom' : 'top', horizontal: focused ? 'right' : 'left' }}
        transformOrigin={{ vertical: focused ? 'top' : 'bottom', horizontal: focused ? 'right' : 'left' }}>
        <MenuItem onClick={() => { closeMenu(); setProfile(true) }}><UserRound size={18} aria-hidden="true" />Profile</MenuItem>
        <MenuItem disabled={signingOut} onClick={() => { closeMenu(); logout() }}><LogOut size={18} aria-hidden="true" />Log out</MenuItem>
      </Menu>
      <AdaptivePanel open={profile} onClose={() => setProfile(false)} labelledBy="profile-title">
        <DialogTitle id="profile-title">Profile</DialogTitle>
        <DialogContent>
          <dl className="profile-facts"><dt>Username</dt><dd>{session.user.username}</dd><dt>Email</dt><dd>{session.user.email}</dd></dl>
          <p className="muted">Account editing is not available yet.</p>
        </DialogContent>
        <DialogActions><Button onClick={() => setProfile(false)}>Close</Button></DialogActions>
      </AdaptivePanel>
    </div>
    <div className="nav-collapse">
      <button type="button" aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
        aria-expanded={!collapsed} title={collapsed ? 'Expand navigation' : 'Collapse navigation'} onClick={toggle}>
        <ChevronLeft size={20} fill="currentColor" aria-hidden="true" />
      </button>
    </div>
  </aside>
}
