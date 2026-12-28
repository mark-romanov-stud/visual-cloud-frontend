import type { ReactNode } from 'react'
import { Check, Mail } from 'lucide-react'
import { Brand } from '../shared/ui'
import { ThemeToggle } from '../shared/ui/ThemeToggle'
import './auth.css'

export function AuthStatusIcon({ kind }: { kind: 'mail' | 'success' }) {
  const Icon = kind === 'mail' ? Mail : Check
  return <span className="auth-status-icon" aria-hidden="true"><Icon size={28} strokeWidth={1.8} /></span>
}

export function AuthLayout({ children, brand = <Brand iconOnly />, showMode = false, demoNotice }: {
  children: ReactNode
  brand?: ReactNode
  showMode?: boolean
  demoNotice?: string
}) {
  return <main className={showMode ? "login auth-layout auth-layout--demo" : "login auth-layout"}>
    <div className="login-tools"><ThemeToggle /></div>
    <div className="login-content">
      <header className="login-brand">{brand}</header>
      {children}
      {showMode && <p className="auth-demo-note">{demoNotice ?? 'Interactive demo · Use sample credentials only'}</p>}
    </div>
  </main>
}
