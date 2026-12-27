import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { ApiError, isMock } from '../api'
import type { WorkflowCard } from '../contracts/workflows'
import { setWorkflowPin } from './api'

type Change = { card?: WorkflowCard; insert?: boolean; pinOnly?: boolean; removeId?: string }
type Listener = (change: Change) => void
type Lock = { signal: AbortSignal; release: () => void }

interface LibraryScope {
  ownerId: string
  managementEnabled: boolean
  pinSupport: boolean
  probePins: boolean
  learnPinSupport: (items: WorkflowCard[]) => void
  optimisticPins: ReadonlyMap<string, WorkflowCard>
  locked: ReadonlySet<string>
  begin: (id: string) => Lock | null
  subscribe: (listener: Listener) => () => void
  notify: (change?: Change) => void
  togglePin: (card: WorkflowCard) => Promise<void>
}

const LibraryContext = createContext<LibraryScope | null>(null)

/** Mounted once per authenticated owner. No library data survives an owner switch.
 * Query collections own pagination; only mutation locks and pending metadata are shared. */
export function WorkflowLibraryProvider({ ownerId, managementEnabled, children }: PropsWithChildren<{
  ownerId: string; managementEnabled: boolean
}>) {
  const [discoveredPins, setDiscoveredPins] = useState<boolean | null>(null)
  const [optimisticPins, setOptimisticPins] = useState<ReadonlyMap<string, WorkflowCard>>(new Map())
  const [locked, setLocked] = useState<ReadonlySet<string>>(new Set())
  const controllers = useRef(new Map<string, AbortController>())
  const listeners = useRef(new Set<Listener>())
  const mounted = useRef(true)
  const notify = useCallback((change: Change = {}) => listeners.current.forEach(listener => listener(change)), [])
  const subscribe = useCallback((listener: Listener) => {
    listeners.current.add(listener)
    return () => { listeners.current.delete(listener) }
  }, [])
  const learnPinSupport = useCallback((items: WorkflowCard[]) => {
    if (items.length) setDiscoveredPins(items.some(item => item.is_pinned !== undefined))
  }, [])
  const begin = useCallback((id: string): Lock | null => {
    if (!mounted.current || controllers.current.has(id)) return null
    const controller = new AbortController()
    controllers.current.set(id, controller)
    setLocked(new Set(controllers.current.keys()))
    return {
      signal: controller.signal,
      release() {
        if (controllers.current.get(id) !== controller) return
        controllers.current.delete(id)
        if (mounted.current) setLocked(new Set(controllers.current.keys()))
      },
    }
  }, [])
  useEffect(() => {
    mounted.current = true
    const pending = controllers.current
    const refresh = () => notify()
    window.addEventListener('focus', refresh)
    return () => {
      mounted.current = false
      window.removeEventListener('focus', refresh)
      pending.forEach(controller => controller.abort())
      pending.clear()
    }
  }, [notify])
  async function togglePin(card: WorkflowCard) {
    if (isMock || card.is_pinned === undefined || card.archived_at !== null) return
    const lock = begin(card.id)
    if (!lock) return
    const next = !card.is_pinned
    setOptimisticPins(previous => new Map(previous).set(card.id, { ...card, is_pinned: next }))
    try {
      const confirmed = await setWorkflowPin(card.id, next, lock.signal)
      if (!lock.signal.aborted) notify({ card: { ...card, ...confirmed }, insert: true, pinOnly: true })
    } catch (failure) {
      // Removing the overlay returns every view to its own last confirmed value.
      if (!lock.signal.aborted) {
        notify(failure instanceof ApiError && failure.status === 404 ? { removeId: card.id } : undefined)
        throw failure
      }
    } finally {
      if (!lock.signal.aborted) setOptimisticPins(previous => {
        const updated = new Map(previous)
        updated.delete(card.id)
        return updated
      })
      lock.release()
    }
  }
  const probePins = !isMock && (managementEnabled || discoveredPins === true)
  const pinSupport = probePins && discoveredPins !== false
  return <LibraryContext.Provider value={{ ownerId, managementEnabled, pinSupport, probePins, learnPinSupport,
    optimisticPins, locked, begin, subscribe, notify, togglePin }}>{children}</LibraryContext.Provider>
}

export function useLibraryScope() {
  const scope = useContext(LibraryContext)
  if (!scope) throw new Error('Workflow library scope is unavailable.')
  return scope
}
