import { useEffect, useRef, useState } from 'react'
import type { WorkflowEditorProps } from './types'

interface LeaveIntent {
  path: string
  resume?: () => void
}

export function useDirtyNavigation(navigate: WorkflowEditorProps['navigate'], initiallyDirty = false, onDiscard?: () => void) {
  const [dirty, setDirty] = useState(initiallyDirty)
  const [leaveTo, setLeaveTo] = useState<LeaveIntent | null>(null)
  const dirtyRef = useRef(initiallyDirty)
  const editorPath = useRef(window.location.pathname)

  useEffect(() => {
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    const interceptNavigation = (event: Event) => {
      if (!dirtyRef.current || !(event instanceof CustomEvent)) return
      const path: unknown = event.detail?.path
      const resume: unknown = event.detail?.resume
      if (typeof path === 'string' && path !== editorPath.current) {
        event.preventDefault()
        setLeaveTo({ path, ...(typeof resume === 'function' ? { resume: () => resume() } : {}) })
      }
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    window.addEventListener('app:navigate', interceptNavigation)
    return () => {
      window.removeEventListener('beforeunload', warnBeforeUnload)
      window.removeEventListener('app:navigate', interceptNavigation)
    }
  }, [])

  function markDirty() {
    dirtyRef.current = true
    setDirty(true)
  }

  function clearDirty() {
    dirtyRef.current = false
    setDirty(false)
  }

  function discardDraft() {
    if (!leaveTo) return
    clearDirty()
    onDiscard?.()
    setLeaveTo(null)
    if (leaveTo.resume) leaveTo.resume()
    else navigate(leaveTo.path)
  }

  return { dirty, leaveTo, markDirty, clearDirty, stay: () => setLeaveTo(null), discardDraft }
}
