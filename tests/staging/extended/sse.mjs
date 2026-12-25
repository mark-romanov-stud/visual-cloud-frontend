import assert from 'node:assert/strict'
import { endpoint } from './browser.mjs'

/** Only store event identity, revision and status, never full snapshots or cookie headers. */
export async function installWireObservation(page) {
  await page.addInitScript(() => {
    const wire = { opened: [], events: [], closed: [], stale: [] }
    window.__be09Wire = wire
    const Native = window.EventSource
    window.EventSource = class extends Native {
      constructor(url, options) {
        super(url, options)
        const path = new URL(String(url), location.origin).pathname
        wire.opened.push({ path, cursor: new URL(String(url), location.origin).searchParams.get('after_revision') })
        for (const type of ['run_snapshot', 'resync']) this.addEventListener(type, event => {
          try {
            const data = JSON.parse(event.data)
            wire.events.push({ path, type, id: event.lastEventId, revision: data.revision, status: data.run?.status })
          } catch { wire.events.push({ path, type, parseError: true }) }
        })
        this.addEventListener('error', () => wire.opened.push({ path, error: true }))
      }
      close() { wire.closed.push(new URL(this.url, location.origin).pathname); return super.close() }
    }
    function observe() {
      const marker = document.querySelector('.run-offline')
      if (marker && !wire.stale.length) wire.stale.push({ revision: Number(document.querySelector('[data-revision]')?.getAttribute('data-revision')), warning: marker.textContent })
    }
    new MutationObserver(observe).observe(document, { childList: true, subtree: true, attributes: true })
  })
}

/** Abort a real browser SSE fetch while leaving actual server payloads untouched. */
export async function interruptFirstStream(page) {
  let requests = 0
  let first = false
  let aborts = 0
  let deadline = 0
  const matches = '**/api/v1/runs/*/events?*'
  const handler = async route => {
    if (!route.request().url().startsWith(endpoint('/runs/'))) return route.continue()
    requests++
    if (!first) { first = true; deadline = Date.now() + 1_000 }
    if (Date.now() < deadline) { aborts++; await route.abort('internetdisconnected') }
    else await route.continue()
  }
  await page.route(matches, handler)
  return {
    async collect(runId) {
      const wire = await page.evaluate(() => window.__be09Wire)
      const path = `/api/v1/runs/${runId}/events`
      const opened = wire.opened.filter(event => event.path === path && !event.error)
      const events = wire.events.filter(event => event.path === path)
      const closed = wire.closed.filter(url => url === path).length
      return { requests, aborts, opened, events, closed, stale: wire.stale, proved: aborts > 0 && wire.stale.length > 0 && requests > aborts && events.length > 0 && closed > 0 }
    },
    async stop() { await page.unroute(matches, handler) },
  }
}

/** Actual native EventSource. Close after the first frame or a terminal snapshot, so no indefinite streams. */
export async function readReplay(page, runId, cursor, mode = 'terminal') {
  return page.evaluate(({ path, mode }) => new Promise(resolve => {
    const events = []
    const stream = new EventSource(path, { withCredentials: true })
    const finish = outcome => { clearTimeout(timer); stream.close(); resolve({ outcome, events }) }
    const timer = setTimeout(() => finish('timeout'), 15_000)
    for (const type of ['run_snapshot', 'resync']) stream.addEventListener(type, event => {
      try {
        const snapshot = JSON.parse(event.data)
        const row = { type, id: event.lastEventId, revision: snapshot.revision, status: snapshot.run?.status }
        events.push(row)
        if (mode === 'first' || ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(row.status)) finish('received')
        else if (events.length > 250) finish('frame_limit')
      } catch { finish('invalid_json') }
    })
    stream.addEventListener('error', () => finish('stream_error'))
  }), { path: `/api/v1/runs/${runId}/events?after_revision=${cursor}`, mode })
}

export function validateEvents(events) {
  assert.ok(events.length > 0, 'No actual stream frames received.')
  for (const [index, event] of events.entries()) {
    assert.equal(event.id, String(event.revision), 'SSE event ID must be the snapshot decimal revision.')
    assert.ok(Number.isInteger(event.revision) && event.revision >= 0)
    if (index && event.type === 'run_snapshot') assert.ok(event.revision > events[index - 1].revision, 'Ordinary SSE revisions must increase.')
  }
}

/** A bounded real stream request demonstrates Last-Event-ID precedence without fabricating a replay frame. */
export async function readHeaderReplay(page, runId, queryCursor, headerCursor) {
  return page.evaluate(async ({ path, headerCursor }) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12_000)
    let reader
    try {
      const response = await fetch(path, { credentials: 'include', signal: controller.signal, headers: { 'Last-Event-ID': String(headerCursor) } })
      if (!response.ok || !response.body) return { status: response.status, event: null }
      reader = response.body.getReader()
      const decoder = new TextDecoder()
      let pending = ''
      while (pending.length < 1_000_000) {
        const { value, done } = await reader.read()
        if (done) break
        pending += decoder.decode(value, { stream: true }).replaceAll('\r\n', '\n')
        let end
        while ((end = pending.indexOf('\n\n')) !== -1) {
          const frame = pending.slice(0, end).split('\n')
          pending = pending.slice(end + 2)
          const type = frame.find(line => line.startsWith('event:'))?.slice(6).trim()
          if (type !== 'run_snapshot' && type !== 'resync') continue
          const id = frame.find(line => line.startsWith('id:'))?.slice(3).trim()
          const data = frame.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n')
          const snapshot = JSON.parse(data)
          return { status: response.status, event: { type, id, revision: snapshot.revision, status: snapshot.run?.status } }
        }
      }
      return { status: response.status, event: null }
    } catch { return { status: null, event: null } }
    finally { clearTimeout(timer); controller.abort(); void reader?.cancel().catch(() => {}) }
  }, { path: `/api/v1/runs/${runId}/events?after_revision=${queryCursor}`, headerCursor })
}
