import type { ComponentPropsWithoutRef, ReactNode } from 'react'

type FileCardProps = Omit<ComponentPropsWithoutRef<'div'>, 'title' | 'children'> & {
  label: ReactNode
  metadata?: ReactNode
  note?: ReactNode
  status?: ReactNode
  actions?: ReactNode
  copyClassName?: string
}

/** Display data and action slots only. Upload, expiry and download ownership
 * remain with feature controllers. Native drag/drop handlers pass through. */
export function FileCard({ label, metadata, note, status, actions, copyClassName, className = '', ...props }: FileCardProps) {
  return <div {...props} className={`shared-file-card ${className}`.trim()}>
    <div className={`shared-file-copy ${copyClassName ?? ''}`.trim()}>
      <strong>{label}</strong>
      {metadata && <div className="muted">{metadata}</div>}
      {note}
    </div>
    {status}
    {actions}
  </div>
}
