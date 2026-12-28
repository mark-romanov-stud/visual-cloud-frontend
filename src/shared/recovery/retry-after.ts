import { useCallback, useEffect, useRef, useState } from 'react'

/** Use the existing wire parser for both delay-seconds and HTTP dates. */
export function retryAfterDeadline(error: unknown, parseSeconds: (value?: string) => number | null): number | undefined {
  if (typeof error !== 'object' || error === null || !('status' in error) || error.status !== 429
    || !('retryAfter' in error) || typeof error.retryAfter !== 'string') return undefined
  const seconds = parseSeconds(error.retryAfter)
  return seconds === null ? undefined : Math.min(Date.now() + seconds * 1000, 8_640_000_000_000_000)
}

/** Wake once at the deadline, rather than announcing a countdown every tick. */
export function useRetryDeadline(deadline?: number) {
  const [clock, setClock] = useState(Date.now)
  const blocked = deadline !== undefined && deadline > clock
  useEffect(() => {
    if (!blocked || deadline === undefined) return
    const timer = window.setTimeout(() => setClock(Date.now()), Math.min(Math.max(1, deadline - Date.now() + 1), 2_147_483_647))
    return () => window.clearTimeout(timer)
  }, [blocked, deadline, clock])
  return blocked
}

/** The ref guards direct handler calls before React has rendered disabled UI. */
export function useRetryAfter(parseSeconds: (value?: string) => number | null) {
  const [retryAt, setRetryAt] = useState<number>()
  const deadline = useRef(0)
  const blocked = useRetryDeadline(retryAt)
  const pause = useCallback((error: unknown) => {
    const next = retryAfterDeadline(error, parseSeconds)
    if (next === undefined) return undefined
    deadline.current = Math.max(deadline.current, next)
    setRetryAt(deadline.current)
    return deadline.current
  }, [parseSeconds])
  const isBlocked = useCallback(() => deadline.current > Date.now(), [])
  return { retryAt, blocked, pause, isBlocked }
}

export function retryAfterMessage(deadline?: number) {
  return deadline === undefined ? '' : ` Try again after ${new Date(deadline).toLocaleTimeString()}.`
}
