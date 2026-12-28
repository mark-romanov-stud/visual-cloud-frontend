import { readFile } from 'node:fs/promises'

const data = JSON.parse(await readFile(new URL('../../fixtures/ui-scenarios.json', import.meta.url), 'utf8'))
export const fixture = id => structuredClone(data.scenarios.find(item => item.id === id).response)
export const saved = data.save_response
const date = '2026-11-24T09:00:00Z'
const uuid = n => '54f00000-0000-4000-8000-' + String(n).padStart(12, '0')
const makeCard = (index, name, codes, inputKind = 'CSV', pinned = false, archived = false) => ({
  id: uuid(index), name, created_at: date, archived_at: archived ? date : null, is_pinned: pinned,
  latest_version: {id: uuid(index + 100), version: 2, created_at: date},
  node_count: codes.length, input_kind: inputKind, operation_codes: codes,
})
const cards = [
  {...data.workflows.items[0], is_pinned: true, input_kind: 'CSV', node_count: 4, operation_codes: ['validate','filter','transform','export']},
  makeCard(2, 'Image resize', ['resize','export'], 'IMAGE', true),
  makeCard(3, 'Monthly revenue', ['filter','transform','export']),
  makeCard(4, 'Customer cleanup', ['transform','validate','export']),
  makeCard(5, 'Archived workflow', ['validate','export'], 'CSV', false, true),
  makeCard(6, 'Archived image resize', ['resize','export'], 'IMAGE', false, true),
  makeCard(7, 'Archived customer cleanup', ['transform','validate','export'], 'CSV', false, true),
]
const session = fixture('session-active')
session.user = {...session.user, display_name: 'Alex Morgan', username: 'visual_fixture', email:'visual@example.invalid'}
session.capabilities = {...session.capabilities, workflow_management: true, profile_editing: true}
// Synthetic, invalid-domain registration data; no real user, mail delivery, or credentials.
export const visualRegistration = {username:'visual_fixture',email:'visual@example.invalid',password:'Visual-only-password-123!'}
const csv = await readFile(new URL('../../fixtures/expected-output.csv', import.meta.url))
const uploadCsv = await readFile(new URL('../../fixtures/input-valid.csv', import.meta.url))

/** Fixture-only browser routing. Never contacts a shared/staging API. */
export async function installVisualFixtures(page, origin, { guest = false, run = 'run-completed', noArchive = false } = {}) {
  const snapshot = fixture(run)
  const unexpected = []
  const cors = {'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'}
  await page.context().route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname, method = req.method()
    if (!path.startsWith('/api/v1/')) {
      if (url.origin === origin) return route.continue()
      return route.abort()
    }
    const p = path.slice('/api/v1'.length)
    const respond = (json, status = 200) => route.fulfill({ json, status, headers: cors })
    const error = (code, status) => respond({error:{code, message:code, field_errors:[]}}, status)
    if (method === 'OPTIONS') return route.fulfill({status:204, headers:cors})
    if (p === '/auth/session') return guest ? error('AUTH_REQUIRED',401) : respond(session)
    if (p === '/auth/registration' || p === '/auth/password-reset') return respond({enabled:true})
    if (p === '/auth/register' && method === 'POST' && guest) {
      const body=req.postDataJSON()
      if (body.username!==visualRegistration.username||body.email!==visualRegistration.email||body.password!==visualRegistration.password)
        return error('INVALID_REQUEST',400)
      return route.fulfill({status:204,headers:cors})
    }
    if (p === '/workflows' && method === 'GET') {
      const match = cards.filter(card =>
        (url.searchParams.get('archived_only') === 'true' ? !noArchive && card.archived_at !== null : card.archived_at === null)
        && (url.searchParams.get('pinned_only') !== 'true' || card.is_pinned)
        && (!url.searchParams.get('q') || card.name.toLowerCase().includes(url.searchParams.get('q').toLowerCase())))
      return respond({items:match, next_cursor:null})
    }
    if (p === '/operations') return respond(data.operations)
    if (p === '/workflows/' + saved.workflow.id) return respond(cards[0])
    if (p === '/workflow-versions/' + saved.version.id) return respond({...saved.version, graph:saved.graph, operations:data.operations.items})
    if (p === '/uploads' && method === 'POST') return respond(data.upload, 201)
    if (p === '/uploads/' + data.upload.id) return respond(data.upload)
    if (p.endsWith('/download')) {
      return route.fulfill({body:csv, headers:{...cors,'Content-Type':'text/csv','Content-Length':String(csv.length)},status:200})
    }
    if (p.includes('/forecast') && method === 'POST') return respond(fixture('forecast-limited'),201)
    if (p === '/runs/' + snapshot.run.id) return respond(snapshot)
    if (p === '/runs/' + snapshot.run.id + '/events') {
      // Finite deterministic stream, with no changing wall-time snapshots.
      return route.fulfill({body:'id: '+snapshot.revision+'\ndata: '+JSON.stringify(snapshot)+'\n\n', status:200, headers:{...cors,'Content-Type':'text/event-stream','Cache-Control':'no-cache'}})
    }
    const detail=fixture('node-selection-fallback')
    if(p===`/runs/${detail.run_id}/nodes/${detail.node_id}`)return respond(detail)
    unexpected.push(method+' '+p)
    return error('RESOURCE_UNAVAILABLE',404)
  })
  return { snapshot, unexpected, uploadCsv }
}
