import type { ReactNode } from 'react'
import Button from '@mui/material/Button'
import { Feedback } from './layout'

/** Decorative indicator: the owning control supplies its stable action name. */
export function PendingIndicator() {
  return <span className="shared-pending-indicator" aria-hidden="true" />
}

/** Structural placeholders contain no invented data and announce once. */
export function StructuralSkeleton({ label, rows = 3, variant = 'detail' }: {
  label: string
  rows?: number
  variant?: 'cards' | 'list' | 'detail' | 'graph'
}) {
  return <div className={`shared-skeleton shared-skeleton--${variant}`} role="status" aria-label={label}>
    <span className="shared-sr-only">{label}</span>
    <div className="shared-skeleton-body" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => <div className="shared-skeleton-row" key={index}>
        <span className="shared-skeleton-icon" />
        <div className="shared-skeleton-copy"><span /><span /><span /></div>
      </div>)}
    </div>
  </div>
}

/** Intentional absence is separate from pending or failed reads. */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <section className="shared-empty-state"><h2>{title}</h2>{children && <div>{children}</div>}</section>
}

/** Retry is supplied only by the owner that knows the operation's contract. */
export function ErrorState({ children, retry, pending = false }: {
  children: ReactNode
  retry?: () => void
  pending?: boolean
}) {
  return <Feedback kind="alert" as="div" className="shared-error-state">
    <div>{children}</div>
    {retry && <Button size="small" variant="outlined" onClick={retry} disabled={pending} aria-busy={pending || undefined}>
      {pending && <PendingIndicator />}Retry
    </Button>}
  </Feedback>
}
