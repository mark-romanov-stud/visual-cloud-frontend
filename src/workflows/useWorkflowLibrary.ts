import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api'
import type { WorkflowCard, WorkflowListSort, WorkflowSection } from '../contracts/workflows'
import { listWorkflows } from './api'
import { appendCards, matchesSection, reconcileCard } from './library-model'
import { useLibraryScope } from './WorkflowLibraryProvider'

/** One query/cursor chain per view; an owner-scoped mutation invalidates both
 * the first page and any outstanding cursor before applying confirmed data. */
export function useWorkflowLibrary(q: string, sort: WorkflowListSort | undefined,
  section: WorkflowSection = 'active', enabled = true, allPages = false) {
  const { subscribe, learnPinSupport, optimisticPins, managementEnabled } = useLibraryScope()
  const [items, setItems] = useState<WorkflowCard[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [retryAt, setRetryAt] = useState<number | null>(null)
  const [retryMore, setRetryMore] = useState(false)
  const [loading, setLoading] = useState(enabled)
  const [supportsServerQuery, setSupportsServerQuery] = useState(false)
  const [reload, setReload] = useState(0)
  const [viewKey, setViewKey] = useState<string | null>(null)
  const initialRequest = useRef<AbortController | null>(null)
  const moreRequest = useRef<AbortController | null>(null)
  const lastQuery = useRef<string | null>(null)
  const retryDeadline = useRef(0)
  const queryActive = Boolean(q || sort)
  const queryKey = JSON.stringify([q, sort, section, enabled, allPages])

  const abortRequests = useCallback(() => {
    initialRequest.current?.abort()
    moreRequest.current?.abort()
    initialRequest.current = null
    moreRequest.current = null
  }, [])

  const recordFailure = useCallback((failure: unknown) => {
    setError(failure instanceof Error ? failure : new Error('Workflows could not be loaded.'))
    if (failure instanceof ApiError && (failure.status === 403 || failure.status === 404)) {
      setItems([])
      setCursor(null)
      setLoaded(false)
    }
    if (failure instanceof ApiError && failure.status === 429 && failure.retryAfter) {
      const seconds = Number(failure.retryAfter)
      const deadline = Number.isFinite(seconds) ? Date.now() + Math.max(0, seconds) * 1000 : Date.parse(failure.retryAfter)
      if (Number.isFinite(deadline) && deadline > Date.now()) {
        retryDeadline.current = deadline
        setRetryAt(deadline)
      }
    }
  }, [])

  useEffect(() => subscribe(change => {
    const coolingDown = retryAt !== null && retryAt > Date.now()
    if (!coolingDown) {
      abortRequests()
      setLoading(enabled)
    }
    if (change.removeId) setItems(previous => previous.filter(item => item.id !== change.removeId))
    if (change.card) {
      const card = change.card
      setItems(previous => reconcileCard(previous, card, section, q, Boolean(change.insert && section !== 'active'), change.pinOnly))
    }
    if (!coolingDown) setReload(value => value + 1)
  }), [q, section, enabled, subscribe, abortRequests, retryAt])

  useEffect(() => {
    const request = new AbortController()
    initialRequest.current = request
    moreRequest.current?.abort()
    moreRequest.current = null
    // A changed query must not display a prior filtered collection. Keep
    // confirmed cards visible during same-query mutation/focus reconciliation.
    if (lastQuery.current !== queryKey) {
      setItems([])
      setCursor(null)
      setLoaded(false)
    }
    lastQuery.current = queryKey
    setViewKey(queryKey)
    const delay = Math.max(0, retryDeadline.current - Date.now())
    setLoading(enabled && delay === 0)
    if (delay === 0) setError(null)
    setRetryMore(false)
    if (!enabled) return () => request.abort()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setError(null)
      try {
        let next: string | null = null
        const seenCursors = new Set<string>()
        let collected: WorkflowCard[] = []
        do {
          const page = await listWorkflows({ q, sort, section, cursor: next ?? undefined }, request.signal)
          if (request.signal.aborted) return
          if (section !== 'archive' && (next === null || page.items.some(item => item.is_pinned !== undefined))) learnPinSupport(page.items)
          const hasLegacyItems = page.items.some(item => item.summary === undefined)
          // Older servers can silently ignore q/sort; don't mislabel results.
          if (queryActive && section === 'active' && hasLegacyItems) throw new Error('Server query is not supported.')
          if (!queryActive) setSupportsServerQuery(page.items.length > 0 && !hasLegacyItems)
          const missingPin = section === 'pinned' && page.items.some(item => item.is_pinned === undefined)
          collected = appendCards(collected, page.items.filter(item => matchesSection(item, section)))
          next = missingPin ? null : page.next_cursor
          if (next !== null) {
            if (seenCursors.has(next)) throw new Error('Invalid workflow cursor cycle.')
            seenCursors.add(next)
          }
        } while (allPages && next !== null)
        // Commit a complete refresh atomically; a failed later page must not
        // replace the last confirmed collection with a partial one.
        setItems(collected)
        setCursor(next)
        setLoaded(true)
        retryDeadline.current = 0
        setRetryAt(null)
      } catch (failure) {
        if (!request.signal.aborted) recordFailure(failure)
      } finally {
        if (initialRequest.current === request) initialRequest.current = null
        if (!request.signal.aborted) setLoading(false)
      }
    }, Math.max(delay, queryActive ? 200 : 0))
    return () => {
      window.clearTimeout(timer)
      request.abort()
      moreRequest.current?.abort()
      moreRequest.current = null
    }
  }, [q, sort, section, enabled, allPages, reload, queryActive, queryKey, learnPinSupport, recordFailure])

  useEffect(() => {
    if (retryAt === null) return
    const timer = window.setTimeout(() => setRetryAt(null), Math.max(0, retryAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [retryAt])

  function refresh() {
    if (retryAt !== null && retryAt > Date.now()) return
    abortRequests()
    setReload(value => value + 1)
  }

  async function loadMore() {
    if (!enabled || viewKey !== queryKey || loading || moreRequest.current || cursor === null || (retryAt !== null && retryAt > Date.now())) return
    if (allPages) { refresh(); return }
    const request = new AbortController()
    moreRequest.current = request
    setError(null)
    setRetryMore(true)
    setLoading(true)
    try {
      const page = await listWorkflows({ q, sort, section, cursor }, request.signal)
      if (request.signal.aborted) return
      if (section !== 'archive' && page.items.some(item => item.is_pinned !== undefined)) learnPinSupport(page.items)
      if (queryActive && section === 'active' && page.items.some(item => item.summary === undefined)) throw new Error('Server query is not supported.')
      const missingPin = section === 'pinned' && page.items.some(item => item.is_pinned === undefined)
      if (page.next_cursor === cursor) throw new Error('Invalid workflow cursor cycle.')
      setItems(previous => appendCards(previous, page.items.filter(item => matchesSection(item, section))))
      setCursor(missingPin ? null : page.next_cursor)
      setRetryAt(null)
    } catch (failure) {
      if (request.signal.aborted) return
      if (failure instanceof ApiError && failure.status === 400 && failure.code === 'INVALID_REQUEST') refresh()
      else recordFailure(failure)
    } finally {
      if (moreRequest.current === request) moreRequest.current = null
      if (!request.signal.aborted) setLoading(false)
    }
  }

  const current = viewKey === queryKey
  let visibleItems = enabled && current ? items : []
  for (const card of enabled && current ? optimisticPins.values() : []) {
    // Update pin metadata in existing cards, and reflect newly pinned rows in
    // the pinned view immediately. Server revalidation restores server ordering.
    visibleItems = reconcileCard(visibleItems, card, section, q, section === 'pinned', true)
  }
  const scopedFailure = error instanceof ApiError && (error.status === 403 || error.status === 404)
  const errorMessage = error instanceof ApiError && error.status === 403 ? 'You do not have access to this workflow library.'
    : error instanceof ApiError && error.status === 404 ? 'This workflow library is unavailable.'
      : error instanceof ApiError && error.status === 429 ? 'Too many requests. Please wait before trying again.'
        : 'Check your connection and try again.'
  return { items: visibleItems, cursor: current ? cursor : null, error: current && error !== null, errorMessage,
    retryBlocked: retryAt !== null && retryAt > Date.now(), retryMore, scopedFailure, loaded: current && loaded,
    loading: enabled && (!current || loading),
    supportsServerQuery: supportsServerQuery || managementEnabled, loadMore, refresh }
}
