import { useEffect, useState } from 'react'

const navigationIndex = 'vcpNavigationIndex'

export function getPath() {
  return window.location.pathname
}

function stateObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {}
}

function historyIndex(): number | null {
  const index = history.state?.[navigationIndex]
  return Number.isSafeInteger(index) ? index : null
}

function ensureIndex(): number {
  const current = historyIndex()
  if (current !== null) return current
  history.replaceState({ ...stateObject(history.state), [navigationIndex]: 0 }, '', location.href)
  return 0
}

/** Ask route-local guards before changing the current workspace or signing out. */
export function requestNavigation(path: string, resume?: () => void) {
  return window.dispatchEvent(new CustomEvent('app:navigate', {
    cancelable: true, detail: { path, ...(resume ? { resume } : {}) },
  }))
}

export function move(path: string, replace = false, state: unknown = null) {
  if (path === getPath()) return
  if (!replace && !requestNavigation(path)) return
  const index = ensureIndex()
  const next = { ...stateObject(state), [navigationIndex]: replace ? index : index + 1 }
  if (replace) history.replaceState(next, '', path)
  else history.pushState(next, '', path)
  window.dispatchEvent(new Event('visual-cloud:location'))
}

export function useLocationPath() {
  const [path, setPath] = useState(getPath)
  useEffect(() => {
    let current = { path: getPath(), index: ensureIndex(), state: history.state }
    let restoring = false
    let bypass = false
    let resumeAfterRestore: (() => void) | null = null

    function update() {
      current = { path: getPath(), index: ensureIndex(), state: history.state }
      setPath(current.path)
    }
    function onPop() {
      if (restoring) {
        restoring = false
        const resume = resumeAfterRestore
        resumeAfterRestore = null
        resume?.()
        return
      }
      if (bypass) { bypass = false; update(); return }
      const target = getPath()
      const targetIndex = historyIndex()
      if (target === current.path) { update(); return }
      const delta = targetIndex === null ? 0 : targetIndex - current.index
      const resume = () => {
        if (delta) {
          const go = () => { bypass = true; history.go(delta) }
          if (restoring) resumeAfterRestore = go
          else go()
        } else move(target)
      }
      if (requestNavigation(target, resume)) { update(); return }
      // Restore the editor's entry while its discard dialog is open.
      // Indexed entries retain back/forward history instead of creating duplicates.
      if (delta) {
        restoring = true
        history.go(-delta)
      } else {
        history.pushState(current.state, '', current.path)
      }
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('visual-cloud:location', update)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('visual-cloud:location', update)
    }
  }, [])
  return path
}
