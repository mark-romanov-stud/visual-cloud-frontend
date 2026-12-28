import { lazy, Suspense, useState, type MouseEvent } from 'react'
import { ChartNoAxesColumnIncreasing, History, List, LogOut, Moon, Pin, Sun, UserRound, Ellipsis } from 'lucide-react'
import { IconButton, ListSubheader, Menu, MenuItem, useMediaQuery } from '@mui/material'
import type { Session } from '../auth/session'
import { Brand, Feedback, ModeBadge } from '../shared/ui'
import { ProfileAvatar } from '../profile/ProfileAvatar'
import type { ProfileUpdater } from '../profile/api'
import { Link } from './Link'
import { useLibraryScope } from '../workflows/WorkflowLibraryProvider'
import { PinnedWorkflowNavigation } from '../workflows/PinnedWorkflowNavigation'
import { getPath, move } from './location'
import { useThemeMode } from '../shared/ui/theme-mode'
import { isLocalMock } from '../api'
import { routeAvailability } from './routes'
import './workspace-navigation.css'

const ProfileDialog = lazy(() => import('../profile/ProfileDialog').then(module => ({ default: module.ProfileDialog })))

export function WorkspaceNavigation({ session, focused, compact = false, collapsed, toggle, research, history, signingOut, logout, updateProfile }: {
  session: Session; focused: boolean; compact?: boolean; collapsed: boolean; toggle: () => void
  research: boolean; history: boolean; signingOut: boolean; logout: () => void; updateProfile: ProfileUpdater
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [profile, setProfile] = useState(false)
  const { pinSupport } = useLibraryScope()
  const phone = useMediaQuery('(max-width: 689px)')
  const { mode, toggle: toggleTheme } = useThemeMode()
  const displayName = session.user.display_name ?? session.user.username
  const open = Boolean(anchor)
  const closeMenu = () => setAnchor(null)
  const openMenu = (event: MouseEvent<HTMLButtonElement>) => setAnchor(event.currentTarget)
  const researchLink = routeAvailability.research
    ? <Link to="/research" current={research} className="workspace-link" label="Research"><ChartNoAxesColumnIncreasing size={20} aria-hidden="true" /><span className="nav-label">Research</span></Link>
    : phone ? <button type="button" className="workspace-link workspace-disabled" aria-disabled="true" aria-label="Research" title="Research — unavailable in this mode"><ChartNoAxesColumnIncreasing size={20} aria-hidden="true" /><span className="nav-label">Research</span></button> : null
  const pins = <PinnedWorkflowNavigation collapsed={collapsed} focused={focused} />
  const accountMenu = <>
      <Menu anchorEl={anchor} open={open} onClose={closeMenu} anchorOrigin={{ vertical: focused ? 'bottom' : 'top', horizontal: phone || focused ? 'right' : 'left' }}
        transformOrigin={{ vertical: focused ? 'top' : 'bottom', horizontal: phone || focused ? 'right' : 'left' }}>
        {compact && <MenuItem onClick={() => { closeMenu(); move('/workflows') }}><List size={18} aria-hidden="true" />My workflows</MenuItem>}
        {compact && pinSupport && <MenuItem onClick={() => { closeMenu(); move('/workflows/pinned') }}><Pin size={18} aria-hidden="true" />Pinned</MenuItem>}
        {compact && routeAvailability.research && <MenuItem onClick={() => { closeMenu(); move('/research') }}><ChartNoAxesColumnIncreasing size={18} aria-hidden="true" />Research</MenuItem>}
        <ListSubheader component="li" sx={{ overflowWrap: 'anywhere', maxWidth: 240, lineHeight: 1.5, py: 1 }}>{displayName}</ListSubheader>
        <MenuItem onClick={() => { closeMenu(); setProfile(true) }}><UserRound size={18} aria-hidden="true" />Profile</MenuItem>
        {routeAvailability.history && <MenuItem selected={history} onClick={() => { closeMenu(); move('/history') }}><History size={18} aria-hidden="true" />History</MenuItem>}
        <MenuItem onClick={() => { toggleTheme(); closeMenu() }}>
          {mode === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
          {mode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        </MenuItem>
        {isLocalMock && <ListSubheader component="li"><ModeBadge /></ListSubheader>}
        <MenuItem disabled={signingOut} onClick={() => { closeMenu(); logout() }}><LogOut size={18} aria-hidden="true" />Log out</MenuItem>
      </Menu>
      {profile && <Suspense fallback={<Feedback kind="status">Loading profile…</Feedback>}>
        <ProfileDialog key={session.user.id} session={session} updateProfile={updateProfile} onClose={() => setProfile(false)} />
      </Suspense>}
  </>
  if (compact) return <>
    <IconButton className="focused-workspace-menu" aria-label="Workspace menu" title="Workspace menu" aria-haspopup="menu" aria-expanded={open} onClick={openMenu}>
      <Ellipsis size={20} aria-hidden="true" />
    </IconButton>
    {accountMenu}
  </>
  return <aside className={focused ? "sidebar sidebar--focused" : "sidebar"}>
    <div className="navigation-brand"><Brand iconOnly={collapsed || focused} /></div>
    <nav aria-label="Workspace">
      <Link to="/workflows" current={!research && !history && getPath() !== '/workflows/pinned'} className="workspace-link" label="My workflows">
        <List size={20} aria-hidden="true" /><span className="nav-label">Workflows</span>
      </Link>
      {phone ? <>{pins}{researchLink}</> : <>{researchLink}{pins}</>}
    </nav>
    <div className="account">
      <button className="workspace-link account-trigger" type="button" aria-label="Profile" title={displayName}
        aria-haspopup="menu" aria-expanded={open} aria-current={history ? 'page' : undefined} onClick={openMenu}>
        <ProfileAvatar user={session.user} />
        <span className="nav-label account-name" title={displayName}>{displayName}</span>
        <span className="mobile-profile-label" aria-hidden="true">Profile</span>
      </button>
      {accountMenu}
    </div>
    <div className="nav-collapse">
      <button type="button" aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
        aria-expanded={!collapsed} title={collapsed ? 'Expand navigation' : 'Collapse navigation'} onClick={toggle}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M13.5 4.8 6.5 10l7 5.2Z" fill="currentColor" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>
      </button>
    </div>
  </aside>
}
