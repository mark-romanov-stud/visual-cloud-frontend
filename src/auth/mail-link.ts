/** Capture a one-time email credential before the first React render.
 * Only transient memory is used; later same-document links are scrubbed too. */
export type MailLinkPath = '/verify-email' | '/reset-password'
export type PublicMailPath = MailLinkPath | '/forgot-password'

export function isMailLinkPath(path: string): path is MailLinkPath {
  return path === '/verify-email' || path === '/reset-password'
}
export function isPublicMailPath(path: string): path is PublicMailPath {
  return isMailLinkPath(path) || path === '/forgot-password'
}
export const mailLinkChanged = 'visual-cloud:mail-link'
let captured: { path: MailLinkPath; token: string | null } | null = null

/** Scrub every fragment on a mail link, even when malformed. */
export function extractMailToken(browser: Pick<Window, 'location' | 'history'>) {
  const { pathname, search, hash } = browser.location
  if (!isMailLinkPath(pathname) || !hash) return null
  browser.history.replaceState(browser.history.state, '', pathname + search)
  const tokens = new URLSearchParams(hash.slice(1)).getAll('token')
  return {
    path: pathname,
    token: tokens.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(tokens[0]) ? tokens[0] : null,
  }
}

function capture() {
  if (!isMailLinkPath(location.pathname)) { captured = null; return }
  const link = extractMailToken(window)
  if (!link) return
  captured = link
  window.dispatchEvent(new Event(mailLinkChanged))
}

/** Consume the matching handoff once; undefined denotes no newer link. */
export function consumeMailLink(path: MailLinkPath): string | null | undefined {
  if (captured?.path !== path) return undefined
  const token = captured.token
  captured = null
  return token
}

if (typeof window !== 'undefined') {
  capture()
  window.addEventListener('popstate', capture)
  window.addEventListener('hashchange', capture)
  window.addEventListener('visual-cloud:location', capture)
}
