import type { ReactNode } from 'react'
import { Check, Mail } from 'lucide-react'
import { isLocalMock, isMock } from '../api'
import { Brand } from '../shared/ui'
import { ThemeToggle } from '../shared/ui/ThemeToggle'
import './auth.css'

export function AuthStatusIcon({ kind }: { kind: 'mail' | 'success' }) {
  const Icon = kind === 'mail' ? Mail : Check
  return <span className="auth-status-icon" aria-hidden="true"><Icon size={28} strokeWidth={1.8} /></span>
}

export function AuthDemoNotice({ text }: { text?: string }) {
  return isLocalMock ? <p className="auth-demo-note">{text ?? (isMock ? 'Interactive demo · Use sample credentials only' : 'Local mock · Use fictional values only')}</p> : null
}

export function AuthLayout({ children, brand = <Brand iconOnly />, showMode = isLocalMock && !isMock, demoNotice, inlineDemoNotice = false }: {
  children: ReactNode
  brand?: ReactNode
  showMode?: boolean
  demoNotice?: string
  inlineDemoNotice?: boolean
}) {
  const localNotice = isLocalMock && showMode
  return <main className={localNotice ? "login auth-layout auth-layout--demo" : "login auth-layout"}>
    <div className="login-tools"><ThemeToggle /></div>
    <div className="login-content">
      <header className="login-brand">{brand}</header>
      {children}
      {localNotice && !inlineDemoNotice && <AuthDemoNotice text={demoNotice} />}
    </div>
  </main>
}
