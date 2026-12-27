import { Component, type ReactNode } from 'react'

type BoundaryState = { failed: boolean }

/** A failed route import or render must never leave a blank application. Reload
 * rather than retrying React.lazy's cached rejection with a stale deployment. */
export class AppErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { failed: false }

  static getDerivedStateFromError(): BoundaryState { return { failed: true } }

  render() {
    if (!this.state.failed) return this.props.children
    return <main className="login">
      <section className="login-form" role="alert">
        <h1>Something went wrong</h1>
        <p>The application could not open this page. Reload to try again.</p>
        <button type="button" className="primary" onClick={() => window.location.reload()}>Reload application</button>
      </section>
    </main>
  }
}
