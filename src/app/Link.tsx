import type { MouseEvent, PropsWithChildren } from 'react'
import { move } from './location'

export function Link({ to, children, current }: PropsWithChildren<{ to: string; current?: boolean }>) {
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    move(to)
  }
  return <a href={to} onClick={follow} aria-current={current ? 'page' : undefined}>{children}</a>
}
