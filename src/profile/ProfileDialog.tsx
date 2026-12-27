import { useEffect, useRef, useState } from 'react'
import { Button, DialogActions, DialogContent, DialogTitle, TextField } from '@mui/material'
import { ApiError } from '../api'
import type { Session } from '../auth/session'
import { avatarColors } from '../contracts/session-features'
import { AdaptivePanel, Feedback } from '../shared/ui'
import { useThemeMode } from '../shared/ui/theme-mode'
import { avatarPalette, displayNameError, profileChanges, profileDraft, profileMatches, profileView, rebaseProfileDraft } from './model'
import type { ProfileUpdater } from './api'
import { ProfileAvatar } from './ProfileAvatar'
import './profile.css'

export function ProfileDialog({ session, updateProfile, onClose }: {
  session: Session; updateProfile: ProfileUpdater; onClose: () => void
}) {
  const { mode } = useThemeMode()
  const [base, setBase] = useState(() => profileDraft(session.user))
  const [draft, setDraft] = useState(base)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const request = useRef<AbortController | null>(null)
  const editable = session.capabilities.profileEditing
  const invalidName = displayNameError(draft.displayName)
  const changes = profileChanges(base, draft)
  const preview = { ...session.user, display_name: draft.displayName?.trim() || undefined, avatar_color: draft.avatarColor ?? undefined }
  const view = profileView(preview, mode)

  useEffect(() => () => request.current?.abort(), [])

  function close() {
    if (!request.current) onClose()
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!editable || invalidName || !changes || request.current) return
    const controller = new AbortController()
    request.current = controller
    setSaving(true)
    setMessage('')
    try {
      const result = await updateProfile(session.user.id, changes, controller.signal)
      if (controller.signal.aborted) return
      if (profileMatches(result.session.user, changes)) {
        onClose()
      } else {
        setBase(profileDraft(result.session.user))
        setDraft(rebaseProfileDraft(result.session.user, changes))
        setMessage('The previous save could not be confirmed. Your edits are preserved against the latest profile. Review them before saving again.')
      }
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return
      if (error instanceof ApiError && error.status === 401) return
      setMessage(error instanceof ApiError && error.status === 403
        ? 'The service does not allow this origin. Your changes have not been confirmed.'
        : error instanceof Error ? error.message : 'Could not save your profile. Your changes are still here.')
    } finally {
      if (request.current === controller) request.current = null
      if (!controller.signal.aborted) setSaving(false)
    }
  }

  return <AdaptivePanel open onClose={close} labelledBy="profile-title">
    <DialogTitle id="profile-title">Profile</DialogTitle>
    <DialogContent>
      <div className="profile-summary">
        <ProfileAvatar user={editable ? preview : session.user} className="avatar profile-avatar" />
        <strong>{editable ? view.name : profileView(session.user, mode).name}</strong>
      </div>
      <dl className="profile-facts"><dt>Username</dt><dd>{session.user.username}</dd><dt>Email</dt><dd>{session.user.email}</dd></dl>
      {editable ? <form id="profile-edit-form" onSubmit={submit} className="profile-form" noValidate>
        <TextField label="Display name" value={draft.displayName ?? ''} disabled={saving}
          placeholder={session.user.username} error={Boolean(invalidName)} helperText={invalidName ?? 'Shown instead of your username.'}
          slotProps={{ htmlInput: { maxLength: 40 } }} onChange={event => {
            setDraft(previous => ({ ...previous, displayName: event.target.value }))
            setMessage('')
          }} fullWidth />
        <Button type="button" className="profile-reset" disabled={saving || draft.displayName === null}
          onClick={() => { setDraft(previous => ({ ...previous, displayName: null })); setMessage('') }}>Reset display name</Button>
        <fieldset className="profile-colors" disabled={saving}>
          <legend>Avatar color</legend>
          <div className="profile-swatches">
            {avatarColors.map(color => {
              const [background, foreground] = avatarPalette[color][mode]
              return <label className="profile-swatch" key={color} title={color}>
                <input type="radio" name="profile-avatar-color" value={color}
                  checked={(draft.avatarColor ?? 'violet') === color} onChange={() => {
                    setDraft(previous => ({ ...previous, avatarColor: color })); setMessage('')
                  }} />
                <span style={{ backgroundColor: background, color: foreground }} aria-hidden="true">{view.initial}</span>
                <span className="profile-color-name">{color}</span>
              </label>
            })}
          </div>
        </fieldset>
        <Button type="button" className="profile-reset" disabled={saving || draft.avatarColor === null}
          onClick={() => { setDraft(previous => ({ ...previous, avatarColor: null })); setMessage('') }}>Reset avatar color</Button>
        {message && <Feedback kind="alert">{message}</Feedback>}
        {saving && <Feedback kind="status">Saving profile…</Feedback>}
      </form> : <p className="muted">Account editing is not available yet.</p>}
    </DialogContent>
    <DialogActions>
      <Button onClick={close} disabled={saving}>{editable ? 'Cancel' : 'Close'}</Button>
      {editable && <Button variant="contained" type="submit" form="profile-edit-form" disabled={saving || Boolean(invalidName) || changes === null}>Save changes</Button>}
    </DialogActions>
  </AdaptivePanel>
}
