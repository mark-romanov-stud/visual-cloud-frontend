import type { ReactNode } from 'react'
import { Brand, ModeBadge } from '../shared/ui'
import { ThemeToggle } from '../shared/ui/ThemeToggle'

export function AuthLayout({ children, brand = <Brand iconOnly />, showMode = false }: {
  children: ReactNode
  brand?: ReactNode
  showMode?: boolean
}) {
  return <main className="login">
    <div className="login-tools">{showMode && <ModeBadge />}<ThemeToggle /></div>
    <div className="login-content">
      <header className="login-brand">{brand}</header>
      {children}
    </div>
  </main>
}
