import { useEffect, useRef, useState } from 'react'

/** One explicit submission at a time; ignore completions after route departure. */
export function useMailAction() {
  const request = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => () => request.current?.abort(), [])

  async function submit(action: (signal: AbortSignal) => Promise<void>, success: () => void, failure: (error: unknown) => void) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    try {
      await action(controller.signal)
      if (!controller.signal.aborted) success()
    } catch (error) {
      if (!controller.signal.aborted) failure(error)
    } finally {
      if (request.current === controller) request.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return { busy, submit }
}
