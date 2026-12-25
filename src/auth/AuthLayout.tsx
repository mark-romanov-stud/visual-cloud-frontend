import type { ReactNode } from 'react'
import { Brand, ModeBadge } from '../shared/ui'

export function AuthLayout({ children, brand = <Brand />, showMode = false }: {
  children: ReactNode
  brand?: ReactNode
  showMode?: boolean
}) {
  return <main className="login">
    <header className="login-brand">{brand}{showMode && <ModeBadge />}</header>
    {children}
  </main>
}
