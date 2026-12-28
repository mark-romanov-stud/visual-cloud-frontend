import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'

const sessionLifetime = 28_800_000
const mailboxLifetime = 28_800_000
const linkLifetime = 900_000
const resendPause = 60_000
const avatarColors = new Set(['violet', 'mint', 'blue', 'amber', 'rose', 'gray'])
const validEmail = value => typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : ''
const syntheticEmail = email => {
  const domain = email.split('@').at(-1)
  return /(?:^|\.)(?:test|invalid)$/.test(domain) || /(?:^|\.)example\.(?:com|net|org)$/.test(domain)
}
const validPassword = value => typeof value === 'string' && value.length <= 1024 && [...value].length >= 15
const hashToken = token => createHash('sha256').update(token).digest('hex')
const present = (object, key) => Object.prototype.hasOwnProperty.call(object, key)
const onlyKeys = (body, keys) => Object.keys(body).every(key => keys.includes(key))

function newCredential(password, verified) {
  const salt = randomBytes(16)
  return { salt, digest: scryptSync(password, salt, 32), verified }
}
function passwordMatches(password, credential) {
  return typeof password === 'string' && password.length <= 1024 &&
    timingSafeEqual(scryptSync(password, credential.salt, 32), credential.digest)
}
function publicUser(account) {
  return {
    id: account.id, email: account.email, username: account.username,
    ...(typeof account.display_name === 'string' ? { display_name: account.display_name } : {}),
    ...(avatarColors.has(account.avatar_color) ? { avatar_color: account.avatar_color } : {}),
  }
}
function mailCookie(request) {
  return request.headers.cookie?.match(/(?:^|;\s*)vcp_mock_mail=([a-f0-9-]+)/i)?.[1]
}
const sessionCookie = token => 'vcp_mock=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800'
const clearSessionCookie = 'vcp_mock=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'
const mailboxCookie = token => 'vcp_mock_mail=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800'

/**
 * Local dev-only auth adapter. The caller owns the session/account collections
 * and the same-origin check. Credentials, mail grants and one-use tokens stay
 * in this private in-memory closure; none are persisted or logged.
 */
export function createParityAuth({ accounts, capabilities, json, problem, bodyJson, sessions, sessionToken, clock = Date.now }) {
  const credentials = new Map(accounts.map(account => [account.id, newCredential('demo-password', true)]))
  const grants = new Map()
  const tokens = new Map()
  const messages = new Map()
  const lastRequest = new Map()
  const accountByEmail = email => accounts.find(item => item.email === email)
  const accountById = id => accounts.find(item => item.id === id)
  const sessionBody = account => ({ user: publicUser(account), capabilities })
  function send(response, status, value, headers) { json(response, status, value, headers); return true }
  function fail(response, status, code, message) { problem(response, status, code, message); return true }
  function invalid(response, message = 'The request is invalid.') { return fail(response, 400, 'INVALID_REQUEST', message) }
  function unauthorized(response) { return fail(response, 401, 'AUTH_REQUIRED', 'Sign in to continue.') }
  function unavailable(response) { return fail(response, 404, 'RESOURCE_UNAVAILABLE', 'This resource is unavailable.') }

  function currentGrant(request) {
    const key = mailCookie(request)
    const grant = grants.get(key)
    if (grant && grant.expires > clock()) return { key, grant }
    if (grant) grants.delete(key)
    return null
  }
  function grantMailbox(request, owner) {
    const existing = currentGrant(request)
    // Each browser mailbox represents exactly one synthetic owner at a time.
    // Switching accounts creates/replaces the grant rather than exposing both.
    const key = existing?.grant.owner === owner ? existing.key : randomUUID()
    if (existing && existing.key !== key) grants.delete(existing.key)
    grants.set(key, { owner, expires: clock() + mailboxLifetime })
    return mailboxCookie(key)
  }
  function hasMailbox(request, user, account) {
    return user?.id === account.id || currentGrant(request)?.grant.owner === account.id
  }
  function issueMail(account, kind) {
    const key = account.id + ':' + kind
    const previous = messages.get(key)
    if (previous) tokens.delete(hashToken(previous.token))
    const token = randomBytes(32).toString('base64url')
    const expires = clock() + linkLifetime
    tokens.set(hashToken(token), { accountId: account.id, kind, expires })
    messages.set(key, { token, expires })
    lastRequest.set(account.email + ':' + kind, clock())
  }
  function revokeMail(accountId, kind) {
    const key = accountId + ':' + kind
    const message = messages.get(key)
    if (message) tokens.delete(hashToken(message.token))
    messages.delete(key)
  }
  function checkToken(token, kind) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null
    const entry = tokens.get(hashToken(token))
    if (!entry || entry.kind !== kind || entry.expires <= clock()) return null
    const account = accountById(entry.accountId)
    return account ? { account, entry } : null
  }
  function resendLimit(response, email, kind) {
    const last = lastRequest.get(email + ':' + kind)
    if (last == null || clock() - last >= resendPause) return false
    const seconds = Math.max(1, Math.ceil((resendPause - (clock() - last)) / 1000))
    const code = kind === 'verification' ? 'EMAIL_VERIFICATION_RATE_LIMITED' : 'PASSWORD_RESET_RATE_LIMITED'
    return send(response, 429, { error: { code, message: 'Too many attempts. Please wait before trying again.',
      field_errors: [], retryable: false, correlation_id: randomUUID() } }, { 'Retry-After': String(seconds) })
  }

  async function route(request, response, target, user) {
    const method = request.method
    if (method === 'GET' && ['/auth/registration', '/auth/password-reset'].includes(target)) {
      return send(response, 200, { enabled: true })
    }
    if (method === 'POST' && target === '/auth/register') {
      const body = await bodyJson(request, response)
      if (!body) return true
      const email = normalizeEmail(body.email)
      const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : ''
      if (!onlyKeys(body, ['email', 'username', 'password']) || !validEmail(email) || !syntheticEmail(email) ||
        !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username) || !validPassword(body.password)) {
        return invalid(response, 'Use a synthetic email address and valid registration fields.')
      }
      if (accountByEmail(email) || accounts.some(account => account.username === username)) {
        return fail(response, 409, 'REGISTRATION_UNAVAILABLE', 'Account creation is unavailable.')
      }
      const account = { id: randomUUID(), email, username }
      credentials.set(account.id, newCredential(body.password, false))
      accounts.push(account)
      issueMail(account, 'verification')
      return send(response, 204, undefined, { 'Set-Cookie': grantMailbox(request, account.id) })
    }

    if (method === 'POST' && target === '/auth/login') {
      const body = await bodyJson(request, response)
      if (!body) return true
      const account = accountByEmail(normalizeEmail(body.email))
      const credential = account && credentials.get(account.id)
      if (!onlyKeys(body, ['email', 'password']) || !credential || !passwordMatches(body.password, credential)) {
        return fail(response, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
      }
      if (!credential.verified) return fail(response, 403, 'EMAIL_VERIFICATION_REQUIRED', 'Verify your email before signing in.')
      const token = randomUUID()
      sessions.delete(sessionToken(request))
      sessions.set(token, { user: account, expires: clock() + sessionLifetime })
      return send(response, 200, sessionBody(account), { 'Set-Cookie': [sessionCookie(token), grantMailbox(request, account.id)] })
    }
    if (method === 'GET' && target === '/auth/session') {
      const account = user && accountById(user.id)
      return account ? send(response, 200, sessionBody(account)) : unauthorized(response)
    }
    if (method === 'POST' && target === '/auth/logout') {
      if (!user) return unauthorized(response)
      sessions.delete(sessionToken(request))
      return send(response, 204, undefined, { 'Set-Cookie': clearSessionCookie })
    }

    if (method === 'POST' && ['/auth/email-verification/resend', '/auth/password-reset/request'].includes(target)) {
      const body = await bodyJson(request, response)
      if (!body) return true
      const email = normalizeEmail(body.email)
      if (!onlyKeys(body, ['email']) || !validEmail(email)) return invalid(response)
      const kind = target.includes('email-verification') ? 'verification' : 'reset'
      if (resendLimit(response, email, kind)) return true
      lastRequest.set(email + ':' + kind, clock())
      const account = accountByEmail(email)
      const credential = account && credentials.get(account.id)
      // No mail or usable credential exists for unknown/non-synthetic addresses.
      // An existing synthetic account's mailbox grant is established at signup
      // or a previous successful login; requesting a reset never grants access.
      if (credential && (kind === 'verification' ? !credential.verified : credential.verified)) issueMail(account, kind)
      return send(response, 204, undefined)
    }

    if (method === 'GET' && target === '/mock/auth/mailbox') {
      const email = normalizeEmail(new URL(request.url ?? '/', 'http://localhost').searchParams.get('email'))
      const account = accountByEmail(email)
      if (!account || !syntheticEmail(email) || !hasMailbox(request, user, account)) return unavailable(response)
      const items = []
      for (const kind of ['verification', 'reset']) {
        const message = messages.get(account.id + ':' + kind)
        if (!message || message.expires <= clock()) continue
        const path = kind === 'verification' ? '/verify-email' : '/reset-password'
        items.push({ kind, link: path + '#token=' + message.token, expires_at: new Date(message.expires).toISOString() })
      }
      return send(response, 200, { items })
    }

    if (method === 'POST' && ['/auth/email-verification/confirm', '/auth/password-reset/confirm'].includes(target)) {
      const reset = target.includes('password-reset')
      const body = await bodyJson(request, response)
      if (!body) return true
      if (!onlyKeys(body, reset ? ['token', 'new_password'] : ['token']) ||
        (reset && !validPassword(body.new_password))) return invalid(response)
      const confirmed = checkToken(body.token, reset ? 'reset' : 'verification')
      if (!confirmed) return fail(response, 410, reset ? 'PASSWORD_RESET_INVALID' : 'EMAIL_VERIFICATION_INVALID', 'This link is no longer valid.')
      const { account } = confirmed
      if (reset) {
        credentials.set(account.id, newCredential(body.new_password, true))
        for (const [key, entry] of sessions) if (entry.user.id === account.id) sessions.delete(key)
      } else credentials.get(account.id).verified = true
      revokeMail(account.id, reset ? 'reset' : 'verification')
      return send(response, 204, undefined, reset && user?.id === account.id ? { 'Set-Cookie': clearSessionCookie } : undefined)
    }

    if (method === 'POST' && target === '/auth/profile') {
      const account = user && accountById(user.id)
      if (!account) return unauthorized(response)
      if (capabilities.profile_editing !== true) return unavailable(response)
      const body = await bodyJson(request, response)
      if (!body) return true
      const name = present(body, 'display_name') && typeof body.display_name === 'string' ? body.display_name.trim() : body.display_name
      if (!onlyKeys(body, ['display_name', 'avatar_color']) || (!present(body, 'display_name') && !present(body, 'avatar_color')) ||
        (present(body, 'display_name') && name !== null && (typeof name !== 'string' || !name || name.length > 40 || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(name))) ||
        (present(body, 'avatar_color') && body.avatar_color !== null && !avatarColors.has(body.avatar_color))) return invalid(response)
      if (present(body, 'display_name')) {
        if (name === null) delete account.display_name
        else account.display_name = name
      }
      if (present(body, 'avatar_color')) {
        if (body.avatar_color === null) delete account.avatar_color
        else account.avatar_color = body.avatar_color
      }
      for (const entry of sessions.values()) if (entry.user.id === account.id) entry.user = account
      return send(response, 200, sessionBody(account))
    }
    return false
  }

  return { route }
}
