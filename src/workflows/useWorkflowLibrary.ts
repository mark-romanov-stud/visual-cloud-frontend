import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api'
import type { WorkflowCard, WorkflowListSort } from '../contracts/workflows'
import { listWorkflows } from './api'

/** Own the query and its opaque cursor together; never append a superseded page. */
export function useWorkflowLibrary(q: string, sort: WorkflowListSort | undefined) {
  const [items, setItems] = useState<WorkflowCard[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [supportsServerQuery, setSupportsServerQuery] = useState(false)
  const [reload, setReload] = useState(0)
  const moreRequest = useRef<AbortController | null>(null)

  const queryActive = Boolean(q || sort)
  useEffect(() => {
    const request = new AbortController()
    moreRequest.current?.abort()
    moreRequest.current = null
    setItems([])
    setCursor(null)
    setLoading(true)
    setError(false)
    const timer = window.setTimeout(() => {
      listWorkflows({ q, sort }, request.signal)
        .then(page => {
          if (request.signal.aborted) return
          const hasLegacyItems = page.items.some(item => item.summary === undefined)
          // Old servers may silently ignore q/sort; don't claim those results are filtered.
          if (queryActive && hasLegacyItems) throw new Error('Server query is not supported.')
          if (!queryActive) setSupportsServerQuery(page.items.length > 0 && !hasLegacyItems)
          setItems(page.items)
          setCursor(page.next_cursor)
        })
        .catch(() => { if (!request.signal.aborted) setError(true) })
        .finally(() => { if (!request.signal.aborted) setLoading(false) })
    }, queryActive ? 200 : 0)
    return () => {
      window.clearTimeout(timer)
      request.abort()
      moreRequest.current?.abort()
      moreRequest.current = null
    }
  }, [q, sort, reload, queryActive])

  function refresh() { setReload(value => value + 1) }

  async function loadMore() {
    if (loading || moreRequest.current || cursor === null) return
    const request = new AbortController()
    moreRequest.current = request
    setError(false)
    setLoading(true)
    try {
      const page = await listWorkflows({ q, sort, cursor }, request.signal)
      if (request.signal.aborted) return
      if (queryActive && page.items.some(item => item.summary === undefined)) throw new Error('Server query is not supported.')
      setItems(previous => {
        const seen = new Set(previous.map(item => item.id))
        return [...previous, ...page.items.filter(item => {
          if (seen.has(item.id)) return false
          seen.add(item.id)
          return true
        })]
      })
      setCursor(page.next_cursor)
    } catch (failure) {
      if (request.signal.aborted) return
      if (failure instanceof ApiError && failure.status === 400 && failure.code === 'INVALID_REQUEST') {
        // Invalid/stale cursor: restart the same query without its cursor.
        setCursor(null)
        refresh()
      } else setError(true)
    } finally {
      if (moreRequest.current === request) moreRequest.current = null
      if (!request.signal.aborted) setLoading(false)
    }
  }
  return { items, setItems, cursor, error, loading, supportsServerQuery, loadMore, refresh }
}
