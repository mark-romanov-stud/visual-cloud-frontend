import { readFile } from 'node:fs/promises'

const data = JSON.parse(await readFile(new URL('../../fixtures/ui-scenarios.json', import.meta.url), 'utf8'))
export const fixture = id => structuredClone(data.scenarios.find(item => item.id === id).response)
export const saved = data.save_response
// Native D/M14–16 use a five-step illustrative graph. Recreate it as a
// local-only typed CSV fixture from real supported operation IDs, not as UI
// overrides or invented staging data. Other scenarios keep the saved graph.
const designNodes = [
  {...saved.graph.nodes[0], title:'Check columns', parameters:{required_columns:['paid','total_eur']}},
  {...saved.graph.nodes[1], title:'Paid', parameters:{column:'paid',operator:'EQ',value:1}},
  {...saved.graph.nodes[1], id:'54f00000-0000-4000-8000-000000000209', title:'Greater than 500', parameters:{column:'total_eur',operator:'GT',value:500}},
  {...saved.graph.nodes[2], title:'Rename column', parameters:{source:'total_eur',target:'amount'}},
  {...saved.graph.nodes[3], title:'Export'},
].map((node,index)=>({...node,position_x:100+192*index,position_y:180}))
export const designEditor = {
  ...saved, workflow:{...saved.workflow,name:'Test Workflow'},
  graph:{nodes:designNodes,edges:designNodes.slice(1).map((node,index)=>({source_node_id:designNodes[index].id,target_node_id:node.id}))},
}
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

// A coherent, explicitly synthetic D/M24 completed-step fixture. The published
// completed snapshot supplies graph and revision; execution and upload identity
// agree across the response, snapshot and downloadable fixture bytes.
function visualCompletedStep(snapshot) {
  const graphNode = snapshot.workflow.graph.nodes.find(node => node.title === 'Validate')
  const state = snapshot.nodes.find(node => node.node_id === graphNode.id)
  const detail = fixture('node-selection-fallback')
  const decision = detail.decisions[0]
  const attempt = detail.attempts[0]
  decision.execution_id = state.execution_id
  decision.input_upload_id = snapshot.input.id
  decision.explanation = 'Synthetic visual example only; not production runtime evidence'
  decision.created_at = snapshot.run.started_at
  decision.sealed_at = snapshot.run.started_at
  const output = {...snapshot.input, id: uuid(241), original_name:'validated.csv',
    size_bytes:uploadCsv.length, created_at:snapshot.run.finished_at}
  Object.assign(attempt, {id:uuid(242), status:'SUCCEEDED', input:snapshot.input, output,
    queued_at:snapshot.run.accepted_at, started_at:snapshot.run.started_at,
    finished_at:snapshot.run.finished_at,
    measurements:{processing_ms:1000, actual_cpu_seconds:null, peak_memory_bytes:null,
      billed_ms:null, modeled_cost:'0.0002000000', cost_model:snapshot.measurements.cost_model,
      unavailable_reason:null, recorded_at:snapshot.measurements.recorded_at}})
  Object.assign(detail, {run_id:snapshot.run.id, execution_id:state.execution_id,
    node_id:graphNode.id, status:state.status, status_reason:null,
    operation:{code:'validate',version:1,parameters:graphNode.parameters}})
  snapshot.intermediate_files.push({upload:output,source_attempt_id:attempt.id})
  return detail
}

/** Fixture-only browser routing. Never contacts a shared/staging API. */
export async function installVisualFixtures(page, origin, { guest = false, run = 'run-completed', noArchive = false, editorDesign = false, healthyRun = false, completedStepView = false } = {}) {
  const snapshot = fixture(run)
  const activeSaved = editorDesign ? designEditor : saved
  const completedStep = completedStepView ? visualCompletedStep(snapshot) : null
  if (healthyRun) {
    // Visual-only variant of the published RUNNING response. Exercise the
    // supported can_cancel capability and a held-open deterministic transport;
    // no app hooks/state bypass and no real API/cancel requests.
    snapshot.capabilities = {...snapshot.capabilities, can_cancel:true, can_run_again:false}
    await page.addInitScript(() => {
      class HeldFixtureStream extends EventTarget {
        static CONNECTING = 0
        static OPEN = 1
        static CLOSED = 2
        readyState = HeldFixtureStream.CONNECTING
        constructor(url) {
          super()
          this.url = String(url)
          queueMicrotask(() => {
            if (this.readyState === HeldFixtureStream.CLOSED) return
            this.readyState = HeldFixtureStream.OPEN
            this.onopen?.(new Event('open'))
          })
        }
        close() { this.readyState = HeldFixtureStream.CLOSED }
      }
      window.EventSource = HeldFixtureStream
    })
  }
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
    if (p === '/workflows/' + saved.workflow.id) return respond(editorDesign ? {...cards[0],name:designEditor.workflow.name,node_count:5,operation_codes:['validate','filter','filter','transform','export']} : cards[0])
    if (p === '/workflow-versions/' + saved.version.id) return respond({...activeSaved.version, graph:activeSaved.graph, operations:data.operations.items})
    if (p === '/uploads' && method === 'POST') return respond(data.upload, 201)
    if (p === '/uploads/' + data.upload.id) return respond(data.upload)
    if (p.endsWith('/download')) {
      const bytes = completedStep && p.includes(completedStep.attempts[0].output.id) ? uploadCsv : csv
      return route.fulfill({body:bytes, headers:{...cors,'Content-Type':'text/csv','Content-Length':String(bytes.length)},status:200})
    }
    if (p.includes('/forecast') && method === 'POST') return respond(fixture('forecast-limited'),201)
    if (p === '/runs/' + snapshot.run.id) return respond(snapshot)
    if (p === '/runs/' + snapshot.run.id + '/events') {
      // Finite deterministic stream, with no changing wall-time snapshots.
      return route.fulfill({body:'id: '+snapshot.revision+'\ndata: '+JSON.stringify(snapshot)+'\n\n', status:200, headers:{...cors,'Content-Type':'text/event-stream','Cache-Control':'no-cache'}})
    }
    if(completedStep && p===`/runs/${completedStep.run_id}/nodes/${completedStep.node_id}`)return respond(completedStep)
    const detail=fixture('node-selection-fallback')
    if(p===`/runs/${detail.run_id}/nodes/${detail.node_id}`)return respond(detail)
    unexpected.push(method+' '+p)
    return error('RESOURCE_UNAVAILABLE',404)
  })
  return { snapshot, unexpected, uploadCsv, activeSaved }
}
