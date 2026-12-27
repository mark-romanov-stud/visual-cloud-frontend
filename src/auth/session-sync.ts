const topic = 'vcp:session-changed'
type SessionChange = 'login' | 'logout'

function isSessionChange(value: unknown): value is SessionChange {
  return value === 'login' || value === 'logout'
}

/** Notify same-origin tabs that the shared cookie may have changed. The event
 * contains no identity or token; every recipient asks the server for its session.
 * This cannot make cookie changes and concurrent server mutations atomic. */
export function connectSessionSync(onChange: (change: SessionChange) => void) {
  let channel: BroadcastChannel | null = null
  try {
    if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(topic)
  } catch { /* Storage events remain a compatible fallback. */ }

  function received(event: MessageEvent) {
    if (isSessionChange(event.data)) onChange(event.data)
  }
  function storageChanged(event: StorageEvent) {
    if (event.key !== topic || event.newValue === null) return
    const kind = event.newValue.split(':', 1)[0]
    if (isSessionChange(kind)) onChange(kind)
  }
  channel?.addEventListener('message', received)
  window.addEventListener('storage', storageChanged)

  return {
    publish(change: SessionChange) {
      if (channel) {
        try { channel.postMessage(change); return } catch { /* Try storage instead. */ }
      }
      try { localStorage.setItem(topic, change + ':' + crypto.randomUUID()) } catch { /* Session changes still work locally. */ }
    },
    close() {
      channel?.removeEventListener('message', received)
      channel?.close()
      window.removeEventListener('storage', storageChanged)
    },
  }
}
