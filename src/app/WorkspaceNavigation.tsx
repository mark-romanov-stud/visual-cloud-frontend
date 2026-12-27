import { lazy, Suspense, useState, type MouseEvent } from 'react'
import { ChevronLeft, ChartNoAxesColumnIncreasing, History, List, LogOut, Pin, UserRound } from 'lucide-react'
import { ListSubheader, Menu, MenuItem } from '@mui/material'
import type { Session } from '../auth/session'
import { Brand, Feedback, ModeBadge } from '../shared/ui'
import { ProfileAvatar } from '../profile/ProfileAvatar'
import type { ProfileUpdater } from '../profile/api'
import { Link } from './Link'
import { ThemeToggle } from '../shared/ui/ThemeToggle'
import { isMock } from '../api'
import { routeAvailability } from './routes'

const ProfileDialog = lazy(() => import('../profile/ProfileDialog').then(module => ({ default: module.ProfileDialog })))

export function WorkspaceNavigation({ session, focused, collapsed, toggle, research, history, signingOut, logout, updateProfile }: {
  session: Session; focused: boolean; collapsed: boolean; toggle: () => void
  research: boolean; history: boolean; signingOut: boolean; logout: () => void; updateProfile: ProfileUpdater
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [profile, setProfile] = useState(false)
  const displayName = session.user.display_name ?? session.user.username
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
      <button className="workspace-link account-trigger" type="button" aria-label="Profile" title={displayName}
        aria-haspopup="menu" aria-expanded={open} onClick={openMenu}>
        <ProfileAvatar user={session.user} />
        <span className="nav-label account-name" title={displayName}>{displayName}</span>
        <span className="mobile-profile-label" aria-hidden="true">Profile</span>
      </button>
      <Menu anchorEl={anchor} open={open} onClose={closeMenu} anchorOrigin={{ vertical: focused ? 'bottom' : 'top', horizontal: focused ? 'right' : 'left' }}
        transformOrigin={{ vertical: focused ? 'top' : 'bottom', horizontal: focused ? 'right' : 'left' }}>
        <ListSubheader component="li" sx={{ overflowWrap: 'anywhere', maxWidth: 240, lineHeight: 1.5, py: 1 }}>{displayName}</ListSubheader>
        <MenuItem onClick={() => { closeMenu(); setProfile(true) }}><UserRound size={18} aria-hidden="true" />Profile</MenuItem>
        <MenuItem disabled={signingOut} onClick={() => { closeMenu(); logout() }}><LogOut size={18} aria-hidden="true" />Log out</MenuItem>
      </Menu>
      {profile && <Suspense fallback={<Feedback kind="status">Loading profile…</Feedback>}>
        <ProfileDialog key={session.user.id} session={session} updateProfile={updateProfile} onClose={() => setProfile(false)} />
      </Suspense>}
    </div>
    <div className="nav-collapse">
      <button type="button" aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
        aria-expanded={!collapsed} title={collapsed ? 'Expand navigation' : 'Collapse navigation'} onClick={toggle}>
        <ChevronLeft size={20} fill="currentColor" aria-hidden="true" />
      </button>
    </div>
  </aside>
}
