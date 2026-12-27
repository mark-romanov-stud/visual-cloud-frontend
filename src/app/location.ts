import { useEffect, useState } from 'react'

export function getPath() {
  return window.location.pathname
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
  if (replace) history.replaceState(state, '', path)
  else history.pushState(state, '', path)
  window.dispatchEvent(new Event('visual-cloud:location'))
}

export function useLocationPath() {
  const [path, setPath] = useState(getPath)
  useEffect(() => {
    function update() { setPath(getPath()) }
    window.addEventListener('popstate', update)
    window.addEventListener('visual-cloud:location', update)
    return () => {
      window.removeEventListener('popstate', update)
      window.removeEventListener('visual-cloud:location', update)
    }
  }, [])
  return path
}
