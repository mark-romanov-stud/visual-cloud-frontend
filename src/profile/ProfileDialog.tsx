import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, Dialog, DialogActions, DialogContent, IconButton } from '@mui/material'
import { Check, Monitor, Moon, RotateCcw, Sun, X } from 'lucide-react'
import { ApiError } from '../api'
import { retryAfterSeconds } from '../auth/mail-model'
import { useCooldown } from '../auth/useCooldown'
import type { Session } from '../auth/session'
import { avatarColors } from '../contracts/session-features'
import { Feedback, PendingIndicator } from '../shared/ui'
import { useThemeMode, type ThemePreference } from '../shared/ui/theme-mode'
import { avatarPalette, displayNameError, profileChanges, profileDraft, profileMatches, rebaseProfileDraft } from './model'
import type { ProfileUpdater } from './api'
import { ProfileAvatar } from './ProfileAvatar'
import './profile.css'

const appearances = [
  { value: 'system', title: 'System', Icon: Monitor }, { value: 'light', title: 'Light', Icon: Sun }, { value: 'dark', title: 'Dark', Icon: Moon },
] as const

export function ProfileDialog({ session, updateProfile, onClose, logout }: {
  session: Session; updateProfile: ProfileUpdater; onClose: () => void; logout?: () => void
}) {
  const { mode, preference, setPreference, setPreviewPreference } = useThemeMode()
  const [appearance, setAppearance] = useState<ThemePreference>(preference)
  const [base, setBase] = useState(() => profileDraft(session.user))
  const [draft, setDraft] = useState(base)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const { remaining, start } = useCooldown()
  const request = useRef<AbortController | null>(null)
  const editable = session.capabilities.profileEditing
  const invalidName = displayNameError(draft.displayName)
  const changes = profileChanges(base, draft)
  const writeCooldown = editable && changes !== null && remaining > 0
  const appearanceChanged = appearance !== preference
  const preview = { ...session.user, display_name: draft.displayName?.trim() || undefined, avatar_color: draft.avatarColor ?? undefined }

  useEffect(() => () => request.current?.abort(), [])
  // The dialog owns the preview; route/owner changes and every close path
  // remove it without writing the committed appearance preference.
  useLayoutEffect(() => () => setPreviewPreference(null), [setPreviewPreference])

  function previewAppearance(value: ThemePreference) {
    setAppearance(value)
    setPreviewPreference(value)
  }

  function close() {
    if (!request.current) onClose()
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (request.current || writeCooldown || (editable && invalidName)) return
    if (!editable || !changes) {
      if (appearanceChanged) {setPreference(appearance); onClose()}
      return
    }
    const controller = new AbortController()
    request.current = controller
    setSaving(true)
    setMessage('')
    try {
      const result = await updateProfile(session.user.id, changes, controller.signal)
      if (controller.signal.aborted) return
      if (profileMatches(result.session.user, changes)) {
        if (appearanceChanged) setPreference(appearance)
        onClose()
      } else {
        setBase(profileDraft(result.session.user))
        setDraft(rebaseProfileDraft(result.session.user, changes))
        setMessage('The previous save could not be confirmed. Your edits are preserved against the latest profile. Review them before saving again.')
      }
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return
      if (error instanceof ApiError && error.status === 401) return
      if (error instanceof ApiError && error.status === 429) {
        const seconds = retryAfterSeconds(error.retryAfter)
        if (seconds !== null) start(seconds)
      }
      setMessage(error instanceof ApiError && error.status === 429
        ? 'Too many attempts. Please wait before saving again. Your edits are preserved.'
        : error instanceof ApiError && error.status === 403
        ? error.code === 'ORIGIN_FORBIDDEN'
          ? 'The service does not allow this origin. Your edits are preserved.'
          : 'Profile changes are not allowed in this session. Your edits are preserved.'
        : error instanceof ApiError && error.status === 404
        ? 'Profile editing is currently unavailable. Your edits are preserved.'
        : error instanceof Error ? error.message : 'Could not save your profile. Your changes are still here.')
    } finally {
      if (request.current === controller) request.current = null
      if (!controller.signal.aborted) setSaving(false)
    }
  }

  const displayName = editable ? draft.displayName ?? '' : session.user.display_name ?? session.user.username
  return <Dialog open onClose={close} aria-labelledby="profile-title" className="profile-dialog"
    slotProps={{ paper: { className: 'profile-panel' }, backdrop: { className: 'profile-backdrop' } }}>
    <header className="profile-header">
      <h2 id="profile-title">Profile</h2>
      <IconButton aria-label="Close dialog" onClick={close} disabled={saving}><X size={16} aria-hidden="true" /></IconButton>
    </header>
    <DialogContent className="profile-content">
      <div className="profile-summary">
        <ProfileAvatar user={editable ? preview : session.user} className="avatar profile-avatar" />
        <span className="profile-username">@{session.user.username}</span>
        <span className="profile-email muted">{session.user.email}</span>
      </div>
      <form id="profile-edit-form" onSubmit={submit} className="profile-form" noValidate>
        {editable ? <>
          <div className="profile-field">
            <label htmlFor="profile-display-name">Display name</label>
            <div className="profile-field-control">
              <input id="profile-display-name" type="text" value={displayName} disabled={saving} placeholder={session.user.username}
                maxLength={40} aria-invalid={Boolean(invalidName)} aria-describedby={invalidName ? 'profile-name-error' : undefined}
                onChange={event => {setDraft(previous => ({ ...previous, displayName: event.target.value })); setMessage('')}} />
              <IconButton type="button" className="profile-reset" aria-label="Reset display name" title="Reset to username" disabled={saving || draft.displayName === null}
                onClick={() => {setDraft(previous => ({ ...previous, displayName: null })); setMessage('')}}><RotateCcw size={15} aria-hidden="true" /></IconButton>
            </div>
            {invalidName && <Feedback id="profile-name-error" kind="alert" className="error">{invalidName}</Feedback>}
          </div>
          <fieldset className="profile-colors" disabled={saving}>
            <legend>Avatar color</legend>
            <div className="profile-swatches">
              {avatarColors.map(color => {
                const [background, foreground] = avatarPalette[color][mode]
                return <label className="profile-swatch" key={color} title={color}>
                  <input type="radio" name="profile-avatar-color" value={color} aria-label={color}
                    checked={(draft.avatarColor ?? 'violet') === color} onChange={() => {setDraft(previous => ({ ...previous, avatarColor: color })); setMessage('')}} />
                  <span className="profile-swatch-dot" style={{ backgroundColor: background, color: foreground }} aria-hidden="true"><Check size={16} strokeWidth={2} /></span>
                </label>
              })}
              {draft.avatarColor !== null && <IconButton type="button" className="profile-reset profile-avatar-reset" aria-label="Reset avatar color" title="Reset avatar color" disabled={saving}
                onClick={() => {setDraft(previous => ({ ...previous, avatarColor: null })); setMessage('')}}><RotateCcw size={15} aria-hidden="true" /></IconButton>}
            </div>
          </fieldset>
        </> : <p className="muted">Account editing is not available yet.</p>}
        <fieldset className="profile-appearance" disabled={saving}>
          <legend>Appearance</legend>
          <div className="profile-appearance-options">
            {appearances.map(({value,title,Icon}) => <label key={value} className="profile-appearance-option">
              <input type="radio" name="profile-appearance" value={value} checked={appearance === value} onChange={() => previewAppearance(value)} />
              <Icon size={16} aria-hidden="true" /><span>{title}</span>
            </label>)}
          </div>
        </fieldset>
        {message && <Feedback className="error" kind="alert">{message}</Feedback>}
        <Feedback className="profile-submission-status" kind="status">{saving ? 'Saving profile…' : ''}</Feedback>
      </form>
    </DialogContent>
    <DialogActions className="profile-actions">
      {logout && <Button className="profile-logout" disabled={saving} onClick={() => {if (!request.current) {onClose(); logout()}}}>Log out</Button>}
      <Button variant="outlined" onClick={close} disabled={saving}>{editable || appearanceChanged ? 'Cancel' : 'Close'}</Button>
      {(editable || appearanceChanged) && <Button variant="contained" type="submit" form="profile-edit-form" aria-label="Save changes" aria-busy={saving} disabled={saving || writeCooldown || (editable && Boolean(invalidName)) || (!appearanceChanged && changes === null)}>{saving && <span className="profile-save-indicator"><PendingIndicator /></span>}{writeCooldown ? `Try again in ${remaining}s` : 'Save'}</Button>}
    </DialogActions>
  </Dialog>
}
