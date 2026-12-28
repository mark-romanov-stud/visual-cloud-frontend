import type { ComponentPropsWithoutRef, ReactNode } from 'react'

type FileCardProps = Omit<ComponentPropsWithoutRef<'div'>, 'title' | 'children'> & {
  label: ReactNode
  icon?: ReactNode
  metadata?: ReactNode
  note?: ReactNode
  status?: ReactNode
  actions?: ReactNode
  copyClassName?: string
}

/** Display data and action slots only. Upload, expiry and download ownership
 * remain with feature controllers. Native drag/drop handlers pass through. */
export function FileCard({ label, icon, metadata, note, status, actions, copyClassName, className = '', ...props }: FileCardProps) {
  const description = <>
    <strong>{label}</strong>
    {metadata != null && <div className="muted">{metadata}</div>}
    {note}
  </>
  return <div {...props} className={`shared-file-card ${className}`.trim()}>
    <div className={`shared-file-copy ${copyClassName ?? ''}`.trim()}>
      {icon != null ? <div className="shared-file-main">
        <span className="shared-file-icon" aria-hidden="true">{icon}</span>
        <div className="shared-file-description">{description}</div>
      </div> : description}
    </div>
    {status}
    {actions}
  </div>
}
