import type { ComponentPropsWithoutRef, HTMLAttributes } from 'react'

function withClass(base: string, extra?: string) {
  return extra ? `${base} ${extra}` : base
}

/** Preserve the page header's semantic element and existing CSS contract. */
export function PageHeader({ className, ...props }: ComponentPropsWithoutRef<'header'>) {
  return <header {...props} className={withClass('page-header', className)} />
}

type PanelProps = HTMLAttributes<HTMLElement> & {
  as?: 'div' | 'section' | 'article'
}

/** A panel is visual only; callers retain the appropriate landmark and ARIA label. */
export function Panel({ as: Element = 'div', className, ...props }: PanelProps) {
  return <Element {...props} className={withClass('panel', className)} />
}

type FeedbackProps = Omit<HTMLAttributes<HTMLElement>, 'role'> & {
  kind: 'status' | 'alert'
  as?: 'p' | 'div' | 'section' | 'span'
}

/** Announce asynchronous state without imposing layout or visual severity. */
export function Feedback({ as: Element = 'p', kind, ...props }: FeedbackProps) {
  return <Element {...props} role={kind} />
}
