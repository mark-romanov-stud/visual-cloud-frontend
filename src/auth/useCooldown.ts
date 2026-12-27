import { useEffect, useState } from 'react'

/** Deadline rather than elapsed ticks, so hidden tabs cannot lose time. */
export function useCooldown(initialSeconds = 0) {
  const [deadline, setDeadline] = useState(() => Date.now() + initialSeconds * 1000)
  const [now, setNow] = useState(() => Date.now())
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000))
  const active = remaining > 0
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [active])
  function start(seconds: number) {
    const current = Date.now()
    setNow(current)
    setDeadline(current + seconds * 1000)
  }
  return { remaining, start }
}
