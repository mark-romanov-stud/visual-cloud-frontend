import { lazy, Suspense, useEffect, useState } from 'react'
import type { FormEvent, MouseEvent, PropsWithChildren } from 'react'
import { createRoot } from 'react-dom/client'
import { CssBaseline, ThemeProvider, createTheme } from '@mui/material'
import { Workflow, LogOut, List, ChartNoAxesColumnIncreasing, History as HistoryIcon } from 'lucide-react'
import { ApiError, api, isDemo, isMock, record, text } from './api'
import type { SessionResponse } from './contracts/http'
import { WorkflowList } from './workflows/WorkflowList'
import { Launch } from './launch'
import './style.css'

const WorkflowEditor = lazy(() => import('./workflows/WorkflowEditor').then(module => ({ default: module.WorkflowEditor })))
const RunView = lazy(() => import('./runs').then(module => ({ default: module.RunView })))
const Research = isMock && (import.meta.env.DEV || isDemo) ? lazy(() => import('./research')) : null
const History = isMock && (import.meta.env.DEV || isDemo) ? lazy(() => import('./history')) : null
const Registration = isMock && (import.meta.env.DEV || isDemo) ? lazy(() => import('./registration')) : null

type Session = Pick<SessionResponse, 'user'>
type SignInState = { status: 'loading' | 'guest'; notice?: string }
  | { status: 'unavailable'; message: string }
  | { status: 'authenticated'; session: Session }

function decodeSession(value: unknown): Session {
  const body = record(value)
  const user = record(body.user)
  record(body.capabilities)
  return { user: { id: text(user.id), email: text(user.email), username: text(user.username) } }
}

function getPath() {
  return window.location.pathname
}

function validReturnPath(path: string) {
  return /^\/workflows(?:\/|$)|^\/runs\//.test(path)
    || (Research !== null && path === '/research')
    || (History !== null && path === '/history')
}

function move(path: string, replace = false) {
  if (path === getPath()) return
  if (!replace && !window.dispatchEvent(new CustomEvent('app:navigate', {
    cancelable: true, detail: { path },
  }))) return
  if (replace) history.replaceState(null, '', path)
  else history.pushState(null, '', path)
  window.dispatchEvent(new Event('visual-cloud:location'))
}

function Link({ to, children, current }: PropsWithChildren<{ to: string; current?: boolean }>) {
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    move(to)
  }
  return <a href={to} onClick={follow} aria-current={current ? 'page' : undefined}>{children}</a>
}

function Brand() {
  return <div className="brand"><span className="brand-icon"><Workflow size={18} aria-hidden="true" /></span>
    <span>Visual Cloud</span></div>
}

function SignIn({ notice, onSuccess }: { notice?: string; onSuccess: (session: Session) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<ApiError | null>(null)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void signIn(email, password)
  }

  async function signIn(loginEmail: string, loginPassword: string) {
    if (submitting) return
    setSubmitting(true)
    setFailure(null)
    try {
      const next = await api.request('auth', '/auth/login', decodeSession, api.json({ email: loginEmail, password: loginPassword }))
      onSuccess(next)
    } catch (error) {
      setFailure(error instanceof ApiError ? error : new ApiError(0, 'NETWORK_ERROR', 'Could not sign in.'))
    } finally {
      setSubmitting(false)
    }
  }

  const invalid = failure?.code === 'INVALID_CREDENTIALS'
  return <main className="login">
    <header className="login-brand"><Brand />{isMock && <span className="mode">{isDemo ? 'Interactive demo' : 'Local demo'}</span>}</header>
    <form className="login-form" onSubmit={submit} aria-busy={submitting}>
      <h1>Sign in</h1>
      {notice && <p className="muted" role="status">{notice}</p>}
      {isDemo && <>
        <p className="muted">Try a temporary sandbox with sample data. No live services are connected. Use fictional data only; your workspace is discarded after sign-out or session expiry (60 minutes).</p>
        <button className="primary" type="button" disabled={submitting}
          onClick={() => void signIn('demo@example.test', 'demo-password')}>Enter demo</button>
        <p className="muted">Or use demo@example.test / demo-password.</p>
      </>}
      <label htmlFor="email">Email</label>
      <input id="email" type="email" autoComplete="username" required
        value={email} onChange={(event) => setEmail(event.currentTarget.value)}
        aria-invalid={invalid} aria-describedby={invalid ? 'login-error' : undefined} />
      <label htmlFor="password">Password</label>
      <input id="password" type="password" autoComplete="current-password" required
        value={password} onChange={(event) => setPassword(event.currentTarget.value)}
        aria-invalid={invalid} aria-describedby={invalid ? 'login-error' : undefined} />
      {failure && <p id="login-error" className="error" role="alert">
        {invalid ? 'Email or password is incorrect.' : failure.message}
        {failure.correlationId && !invalid && <Diagnostic id={failure.correlationId} />}
      </p>}
      <button className="primary" type="submit" disabled={submitting}>
        {submitting ? 'Signing in…' : 'Sign in'}
      </button>
      {Registration && <Link to="/register">Create demo account</Link>}
    </form>
  </main>
}

function Diagnostic({ id }: { id: string }) {
  const [copied, setCopied] = useState(false)
  return <span className="diagnostic"><code>{id}</code>
    <button type="button" onClick={() => {
      void navigator.clipboard.writeText(id).then(() => setCopied(true), () => setCopied(false))
    }}>{copied ? 'Copied' : 'Copy ID'}</button></span>
}

function Workspace({ session, path, signOut }: {
  session: Session; path: string; signOut: () => Promise<void>
}) {
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')
  const [acceptedRunId, setAcceptedRunId] = useState<string | null>(null)
  const edit = path.match(/^\/workflows\/([a-zA-Z0-9-]+)\/edit$/)
  const launch = path.match(/^\/workflows\/([a-zA-Z0-9-]+)\/versions\/([a-zA-Z0-9-]+)\/launch$/)
  const run = path.match(/^\/runs\/([a-zA-Z0-9-]+)$/)
  const research = Research !== null && path === '/research'
  const historyView = History !== null && path === '/history'

  useEffect(() => {
    if (acceptedRunId && path !== `/runs/${encodeURIComponent(acceptedRunId)}`) setAcceptedRunId(null)
  }, [acceptedRunId, path])

  function openAcceptedRun(id: string) {
    setAcceptedRunId(id)
    move(`/runs/${encodeURIComponent(id)}`)
  }

  let content
  if (path === '/' || path === '/workflows') content = <WorkflowList navigate={move} />
  else if (path === '/workflows/new' || edit) content = <Suspense fallback={<p role="status">Loading editor…</p>}>
    <WorkflowEditor workflowId={edit?.[1]} navigate={move} />
  </Suspense>
  else if (launch) content = <Launch workflowId={launch[1]} versionId={launch[2]} navigate={move} openAcceptedRun={openAcceptedRun} />
  else if (run) content = <Suspense fallback={<p role="status">Loading run…</p>}>
    <RunView runId={run[1]} navigate={move} replayFromStart={run[1] === acceptedRunId} />
  </Suspense>
  else if (History && historyView) content = <Suspense fallback={<p role="status">Loading run history…</p>}>
    <History userId={session.user.id} navigate={move} />
  </Suspense>
  else if (Research && research) content = <Suspense fallback={<p role="status">Loading research fixtures…</p>}>
    <Research />
  </Suspense>
  else content = <section className="page"><h1>Resource unavailable</h1>
    <p className="muted">This item could not be opened.</p><Link to="/workflows">Back to my workflows</Link></section>

  function logout() {
    if (!window.dispatchEvent(new CustomEvent('app:navigate', {
      cancelable: true, detail: { path: '/login', resume: () => void finishLogout() },
    }))) return
    void finishLogout()
  }

  async function finishLogout() {
    setSigningOut(true)
    setError('')
    try {
      await signOut()
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Could not sign out.')
    } finally {
      setSigningOut(false)
    }
  }

  return <div className="workspace">
    <a className="skip" href="#main-content">Skip to content</a>
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Workspace">
        <Link to="/workflows" current={!research && !historyView}><List size={16} aria-hidden="true" />My workflows</Link>
        {History && <Link to="/history" current={historyView}>
          <HistoryIcon size={16} aria-hidden="true" />History
        </Link>}
        {Research && <Link to="/research" current={research}>
          <ChartNoAxesColumnIncreasing size={16} aria-hidden="true" />Research
        </Link>}
      </nav>
      <div className="account">
        <span className="avatar" aria-hidden="true">{session.user.username.slice(0, 1).toUpperCase()}</span>
        <span title={session.user.email}>{session.user.username}</span>
        <button type="button" aria-label="Sign out" title="Sign out" disabled={signingOut}
          onClick={logout}><LogOut size={15} aria-hidden="true" /></button>
      </div>
    </aside>
    <div className="workspace-main">
      <header className="topbar"><span>Workspace</span>
        {isMock && <span className="mode">{isDemo ? 'Interactive demo' : 'Local demo'}</span>}</header>
      {error && <p className="session-error error" role="alert">{error}</p>}
      <main id="main-content" tabIndex={-1} key={path}>{content}</main>
    </div>
  </div>
}

function App() {
  const [path, setPath] = useState(getPath)
  const [state, setState] = useState<SignInState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    function update() { setPath(getPath()) }
    window.addEventListener('popstate', update)
    window.addEventListener('visual-cloud:location', update)
    return () => {
      window.removeEventListener('popstate', update)
      window.removeEventListener('visual-cloud:location', update)
    }
  }, [])

  useEffect(() => {
    function invalidate() {
      api.reset()
      setState((previous) => ({
        status: 'guest',
        notice: previous.status === 'authenticated' ? 'Your session ended. Sign in to continue.' : undefined,
      }))
    }
    window.addEventListener('visual-cloud:auth-required', invalidate)
    return () => window.removeEventListener('visual-cloud:auth-required', invalidate)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void api.request('auth', '/auth/session', decodeSession, { signal: controller.signal })
      .then((session) => {
        if (controller.signal.aborted) return
        setState({ status: 'authenticated', session })
        if (getPath() === '/login' || getPath() === '/') move('/workflows', true)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.code === 'AUTH_REQUIRED') return
        setState({ status: 'unavailable', message: error instanceof ApiError ? error.message : 'Could not restore the session.' })
      })
    return () => controller.abort()
  }, [attempt])

  async function signOut() {
    await api.request('auth', '/auth/logout', () => null, { method: 'POST' })
    api.reset()
    setState({ status: 'guest' })
    move('/login', true)
  }

  function signedIn(session: Session) {
    api.reset()
    setState({ status: 'authenticated', session })
    if (!validReturnPath(getPath())) move('/workflows', true)
  }

  if (state.status === 'authenticated') {
    return <Workspace session={state.session} path={path} signOut={signOut} />
  }
  if (state.status === 'guest') {
    if (Registration && path === '/register') return <Suspense fallback={<p role="status">Loading registration demo…</p>}>
      <Registration brand={<Brand />} signIn={<Link to="/login">Back to sign in</Link>} />
    </Suspense>
    return <SignIn notice={state.notice} onSuccess={signedIn} />
  }
  if (state.status === 'unavailable') return <main className="login">
    <header className="login-brand"><Brand /></header>
    <section className="login-form">
      <h1>Service unavailable</h1><p role="alert" className="error">{state.message}</p>
      <button onClick={() => { setState({ status: 'loading' }); setAttempt(attempt + 1) }}>Try again</button>
    </section>
  </main>
  return <main className="login"><header className="login-brand"><Brand /></header>
    <p className="login-form muted" role="status">Restoring session…</p></main>
}

const theme = createTheme({
  palette: {
    mode: 'dark',
    background: { default: '#151515', paper: '#1d1d1d' },
    primary: { main: '#ededed', contrastText: '#171717' },
    text: { primary: '#e8e8e8', secondary: '#ababab' },
    divider: '#353535',
    success: { main: '#a1cfb1' }, error: { main: '#f1a3a8' },
    warning: { main: '#e7c485' }, info: { main: '#a8c9ee' },
  },
  typography: {
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    fontSize: 13,
    button: { textTransform: 'none', fontWeight: 650 },
  },
  shape: { borderRadius: 8 },
  components: {
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: { minHeight: 32 } } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
  },
})

const root = document.getElementById('root')
if (root) createRoot(root).render(<ThemeProvider theme={theme}><CssBaseline /><App /></ThemeProvider>)
