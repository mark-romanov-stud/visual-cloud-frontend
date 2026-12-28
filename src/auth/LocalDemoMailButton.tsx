import { useState } from 'react'
import { api, isLocalMock, isMock, items, record, text } from '../api'
import { Feedback } from '../shared/ui'
import { useMailAction } from './useMailAction'

/** Retrieves only a browser-granted local synthetic message. The normal public
 * mail-link route still requires explicit confirmation and consumes its token. */
export function LocalDemoMailButton({ email, kind }: { email: string; kind: 'verification' | 'reset' }) {
  const { busy, submit } = useMailAction()
  const [unavailable, setUnavailable] = useState(false)
  if (!isLocalMock || isMock) return null

  function open() {
    setUnavailable(false)
    void submit(async signal => {
      const response = await fetch(api.url('auth', '/mock/auth/mailbox?email=' + encodeURIComponent(email.trim().toLowerCase())), {
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      })
      if (!response.ok) throw Error('Local mailbox unavailable')
      const messages = items(record(await response.json()).items, record)
      const message = messages.find(item => item.kind === kind)
      const link = text(message?.link)
      const pattern = kind === 'verification' ? /^\/verify-email#token=[A-Za-z0-9_-]{43}$/ : /^\/reset-password#token=[A-Za-z0-9_-]{43}$/
      if (!pattern.test(link)) throw Error('Invalid local message')
      signal.throwIfAborted()
      window.location.assign(link)
    }, () => {}, () => setUnavailable(true))
  }

  return <>
    <button className="auth-local-mail-button primary" type="button" disabled={busy} onClick={open}>
      {busy ? 'Opening local mailbox…' : kind === 'verification' ? 'Open local verification email' : 'Open local password reset email'}
    </button>
    <p className="muted auth-field-hint">Local mock mailbox only. No real email is sent.</p>
    {unavailable && <Feedback kind="status">No local message is available in this browser.</Feedback>}
  </>
}
