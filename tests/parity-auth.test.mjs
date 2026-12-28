import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createParityAuth } from '../mock/parity-auth.mjs'

const demo = { id: 'demo-id', email: 'demo@example.test', username: 'demo' }
const second = { id: 'second-id', email: 'second@example.test', username: 'second' }
const capabilities = { registration: true, workflow_management: true, profile_editing: true,
  cancellation: true, supported_input_kinds: ['CSV'], max_upload_bytes: 10_485_760, max_graph_nodes: 30 }
const synthetic = { email: 'New@Example.Invalid', username: 'New_User', password: 'synthetic-password' }
const cookieValue = (headers, name) => (Array.isArray(headers?.['Set-Cookie']) ? headers['Set-Cookie'] : [headers?.['Set-Cookie']])
  .filter(Boolean).map(cookie => cookie.split(';')[0]).find(cookie => cookie.startsWith(name + '='))
const tokenFrom = link => new URL(link, 'http://localhost').hash.slice('#token='.length)

function fixture() {
  let now = Date.parse('2026-12-28T15:00:00Z')
  const accounts = [structuredClone(demo), structuredClone(second)]
  const sessions = new Map()
  const sessionToken = request => request.headers.cookie?.match(/(?:^|;\s*)vcp_mock=([a-f0-9-]+)/i)?.[1]
  function json(response, status, value, headers = {}) { Object.assign(response, { status, value, headers }) }
  function problem(response, status, code, message) { json(response, status, { error: { code, message, field_errors: [] } }) }
  const { route } = createParityAuth({ accounts, capabilities, json, problem, sessions, sessionToken,
    bodyJson: async request => request.body, clock: () => now })
  async function call(method, url, body, cookies = []) {
    const target = new URL(url, 'http://localhost').pathname
    const request = { method, url, body, headers: { cookie: cookies.filter(Boolean).join('; ') } }
    const session = sessions.get(sessionToken(request))
    const user = session?.expires > now ? session.user : undefined
    const response = {}
    assert.equal(await route(request, response, target, user), true)
    return response
  }
  return { call, accounts, sessions, advance: ms => { now += ms }, route }
}

test('mock parity registration is synthetic-only, validates DTOs and requires explicit verification', async () => {
  const { call, accounts } = fixture()
  assert.deepEqual((await call('GET', '/auth/registration')).value, { enabled: true })
  assert.deepEqual((await call('GET', '/auth/password-reset')).value, { enabled: true })
  for (const body of [
    { ...synthetic, email: 'real@gmail.com' },
    { ...synthetic, email: 'bad' },
    { ...synthetic, username: '!bad' },
    { ...synthetic, password: 'short' },
    { ...synthetic, password: '😀'.repeat(14) },
    { ...synthetic, display_name: 'Unexpected' },
  ]) assert.equal((await call('POST', '/auth/register', body)).status, 400)
  const registered = await call('POST', '/auth/register', synthetic)
  assert.equal(registered.status, 204)
  const grant = cookieValue(registered.headers, 'vcp_mock_mail')
  assert.ok(grant && registered.headers['Set-Cookie'].includes('HttpOnly'))
  const account = accounts.at(-1)
  assert.deepEqual(Object.keys(account).sort(), ['email', 'id', 'username'])
  assert.equal(account.email, 'new@example.invalid')
  assert.equal(account.username, 'new_user')
  assert.equal((await call('POST', '/auth/register', synthetic)).status, 409)
  const blocked = await call('POST', '/auth/login', { email: account.email, password: synthetic.password }, [grant])
  assert.equal(blocked.status, 403)
  assert.equal(blocked.value.error.code, 'EMAIL_VERIFICATION_REQUIRED')
  const mailboxUrl = '/mock/auth/mailbox?email=' + encodeURIComponent(account.email)
  assert.equal((await call('GET', mailboxUrl)).status, 404)
  assert.equal((await call('GET', '/mock/auth/mailbox?email=demo@example.test', undefined, [grant])).status, 404)
  const mailbox = await call('GET', mailboxUrl, undefined, [grant])
  assert.equal(mailbox.status, 200)
  assert.equal(mailbox.value.items.length, 1)
  assert.equal(mailbox.value.items[0].kind, 'verification')
  assert.match(mailbox.value.items[0].link, /^\/verify-email#token=[A-Za-z0-9_-]{43}$/)
  const token = tokenFrom(mailbox.value.items[0].link)
  assert.equal((await call('POST', '/auth/password-reset/confirm', { token, new_password: 'a-new-synthetic-password' })).status, 410)
  assert.equal((await call('POST', '/auth/email-verification/confirm', { token })).status, 204)
  assert.equal((await call('POST', '/auth/email-verification/confirm', { token })).status, 410)
  assert.deepEqual((await call('GET', mailboxUrl, undefined, [grant])).value, { items: [] })
  const login = await call('POST', '/auth/login', { email: 'New@Example.Invalid', password: synthetic.password }, [grant])
  assert.equal(login.status, 200)
  assert.deepEqual(login.value, { user: account, capabilities })
  assert.equal(JSON.stringify(login.value).includes(synthetic.password), false)
  assert.ok(cookieValue(login.headers, 'vcp_mock'))
})

test('mock parity profile changes are partial, validated, owner-scoped and returned through session DTO', async () => {
  const { call, accounts } = fixture()
  const login = await call('POST', '/auth/login', { email: demo.email, password: 'demo-password' })
  const session = cookieValue(login.headers, 'vcp_mock')
  assert.ok(session)
  assert.equal((await call('POST', '/auth/profile', { display_name: 'Other' })).status, 401)
  for (const body of [
    {}, { id: second.id, display_name: 'Wrong owner' }, { display_name: ' ' }, { display_name: 'a\nb' },
    { display_name: 'a'.repeat(41) }, { avatar_color: 'unknown' },
  ]) assert.equal((await call('POST', '/auth/profile', body, [session])).status, 400)
  const changed = await call('POST', '/auth/profile', { display_name: '  Demo person  ', avatar_color: 'mint' }, [session])
  assert.deepEqual(changed.value.user, { ...demo, display_name: 'Demo person', avatar_color: 'mint' })
  assert.deepEqual((await call('GET', '/auth/session', undefined, [session])).value.user, changed.value.user)
  assert.deepEqual(accounts.find(account => account.id === second.id), second)
  const partial = await call('POST', '/auth/profile', { avatar_color: 'blue' }, [session])
  assert.equal(partial.value.user.display_name, 'Demo person')
  const reset = await call('POST', '/auth/profile', { display_name: null, avatar_color: null }, [session])
  assert.deepEqual(reset.value.user, demo)
  assert.equal((await call('POST', '/auth/logout', {}, [session])).status, 204)
  assert.equal((await call('GET', '/auth/session', undefined, [session])).status, 401)
})

test('mock parity reset issues only local one-use tokens, revokes owner sessions only and enforces cooldown', async () => {
  const { call, sessions, advance } = fixture()
  const owner = await call('POST', '/auth/login', { email: demo.email, password: 'demo-password' })
  const session = cookieValue(owner.headers, 'vcp_mock')
  const grant = cookieValue(owner.headers, 'vcp_mock_mail')
  const other = await call('POST', '/auth/login', { email: second.email, password: 'demo-password' })
  const otherSession = cookieValue(other.headers, 'vcp_mock')
  const otherGrant = cookieValue(other.headers, 'vcp_mock_mail')
  assert.equal((await call('POST', '/auth/password-reset/request', { email: 'unknown@example.invalid' })).status, 204)
  assert.equal((await call('GET', '/mock/auth/mailbox?email=unknown@example.invalid', undefined, [grant])).status, 404)
  assert.equal((await call('POST', '/auth/password-reset/request', { email: demo.email })).status, 204)
  const limited = await call('POST', '/auth/password-reset/request', { email: demo.email })
  assert.equal(limited.status, 429)
  assert.equal(limited.headers['Retry-After'], '60')
  assert.equal((await call('GET', '/mock/auth/mailbox?email=demo@example.test', undefined, [otherSession, otherGrant])).status, 404)
  const getMail = () => call('GET', '/mock/auth/mailbox?email=demo@example.test', undefined, [grant])
  const first = tokenFrom((await getMail()).value.items[0].link)
  advance(60_000)
  assert.equal((await call('POST', '/auth/password-reset/request', { email: demo.email })).status, 204)
  const next = tokenFrom((await getMail()).value.items[0].link)
  assert.notEqual(first, next)
  assert.equal((await call('POST', '/auth/password-reset/confirm', { token: first, new_password: 'changed-password-15' })).status, 410)
  assert.equal((await call('POST', '/auth/password-reset/confirm', { token: next, new_password: 'short' })).status, 400)
  assert.equal((await call('POST', '/auth/password-reset/confirm', { token: next, new_password: 'changed-password-15' }, [otherSession])).status, 204)
  assert.equal((await call('GET', '/auth/session', undefined, [session])).status, 401)
  assert.equal((await call('GET', '/auth/session', undefined, [otherSession])).status, 200)
  assert.equal(sessions.size, 1)
  assert.equal((await call('POST', '/auth/password-reset/confirm', { token: next, new_password: 'changed-password-15' })).status, 410)
  assert.equal((await call('POST', '/auth/login', { email: demo.email, password: 'demo-password' })).status, 401)
  assert.equal((await call('POST', '/auth/login', { email: demo.email, password: 'changed-password-15' })).status, 200)
})

test('expired tokens and unknown routes are rejected without exposing mailbox contents', async () => {
  const { call, advance, route } = fixture()
  const registered = await call('POST', '/auth/register', synthetic)
  const grant = cookieValue(registered.headers, 'vcp_mock_mail')
  const url = '/mock/auth/mailbox?email=new@example.invalid'
  const token = tokenFrom((await call('GET', url, undefined, [grant])).value.items[0].link)
  advance(901_000)
  assert.deepEqual((await call('GET', url, undefined, [grant])).value, { items: [] })
  assert.equal((await call('POST', '/auth/email-verification/confirm', { token })).status, 410)
  assert.equal((await route({ method: 'GET', headers: {} }, {}, '/operations')), false)
})
