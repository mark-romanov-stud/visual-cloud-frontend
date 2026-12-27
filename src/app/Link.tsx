import type { MouseEvent, PropsWithChildren } from 'react'
import { move } from './location'

export function Link({ to, children, current, className, label }: PropsWithChildren<{ to: string; current?: boolean; className?: string; label?: string }>) {
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    move(to)
  }
  return <a href={to} onClick={follow} className={className} aria-label={label} data-tooltip={label} aria-current={current ? 'page' : undefined}>{children}</a>
}
