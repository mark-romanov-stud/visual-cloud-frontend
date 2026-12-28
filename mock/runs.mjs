import { randomUUID } from 'node:crypto'
import { applyOperation, readCsv, writeCsv } from './csv.mjs'
import { now } from './workflows.mjs'
import { executeImageOperation, imageFileFromVerified, ImageMockError } from './parity-image.mjs'

export function fileRecord(owner, bytes, name) {
  const dto = {
    id: randomUUID(), original_name: name, media_kind: 'CSV', size_bytes: bytes.length, decoded_pixels: null,
    state: 'COMPLETE', created_at: now(), expires_at: null,
    availability: { can_download: true, reason: null }, validation: { state: 'PASSED', safe_message: null },
  }
  return { owner, bytes, dto }
}

export function createRun({ owner, version, input, forecast, priority, operations, decisionFixture, storeFile }) {
  const id = randomUUID()
  const graph = version.graph
  const workflow = {
    id: version.workflow.id, name: version.workflow.name, graph,
    version: { id: version.version.id, version: version.version.version },
  }
  const run = {
    id, workflow_version_id: workflow.version.id, input_upload_id: input.dto.id,
    policy_version_id: forecast.policy_version_id, priority, status: 'ACCEPTED', accepted_at: now(),
    started_at: null, finished_at: null, error_code: null, safe_error_message: null, cancel_requested_at: null,
  }
  const nodes = graph.nodes.map(node => ({
    execution_id: randomUUID(), node_id: node.id, status: 'PENDING',
    status_reason: null, current_attempt: null, retry: null,
  }))
  const accepted = { run_id: id, status: run.status, workflow_version_id: run.workflow_version_id,
    input_upload_id: run.input_upload_id, priority, accepted_at: run.accepted_at }
  const decisions = new Map()
  const attempts = new Map()
  const listeners = new Set()
  const history = []
  const results = []
  const intermediate_files = []

  function publish() {
    const snapshot = structuredClone({
      revision: history.length + 1, observed_at: now(), run, workflow, input: input.dto, nodes,
      results, intermediate_files, measurements: null, capabilities: { can_cancel: false, can_run_again: true },
    })
    history.push(snapshot)
    for (const listener of listeners) listener(snapshot)
  }

  const outgoing = new Map(graph.edges.map(edge => [edge.source_node_id, edge.target_node_id]))
  const targets = new Set(outgoing.values())
  const ordered = []
  let head = graph.nodes.find(node => !targets.has(node.id))
  while (head) {
    ordered.push(head)
    head = graph.nodes.find(node => node.id === outgoing.get(head.id))
  }

  function nodeDetail(nodeId) {
    const node = nodes.find(candidate => candidate.node_id === nodeId)
    const graphNode = graph.nodes.find(candidate => candidate.id === nodeId)
    if (!node || !graphNode) return undefined
    const operation = operations.find(candidate => candidate.id === graphNode.operation_version_id)
    return { run_id: id, execution_id: node.execution_id, node_id: nodeId,
      operation: { code: operation.code, version: operation.version, parameters: graphNode.parameters },
      status: node.status, status_reason: node.status_reason, decisions: decisions.get(nodeId) ?? [],
      attempts: attempts.get(nodeId) ?? [] }
  }

  async function execute() {
    await new Promise(resolve => setTimeout(resolve, 360))
    run.status = 'RUNNING'
    run.started_at = now()
    let activeFile = input
    const imageInput = input.dto.media_kind === 'IMAGE'
    let data = imageInput ? null : readCsv(input.bytes)
    for (const [index, graphNode] of ordered.entries()) {
      const node = nodes.find(candidate => candidate.node_id === graphNode.id)
      const operation = operations.find(candidate => candidate.id === graphNode.operation_version_id)
      const decision = structuredClone(decisionFixture.decisions[0])
      const selected = priority === 'FASTEST' ? 'LAMBDA' : 'WORKER'
      Object.assign(decision, {
        id: randomUUID(), execution_id: node.execution_id, input_upload_id: activeFile.dto.id,
        created_at: now(), sealed_at: now(),
        selected_candidate_id: decision.candidates.find(item => item.runtime_configuration.environment === selected).id,
        explanation: 'Synthetic local selection · limited evidence',
      })
      const attempt = {
        id: randomUUID(), selection_decision_id: decision.id, attempt_number: 1, status: 'RUNNING',
        queued_at: now(), started_at: now(), finished_at: null, error_code: null, safe_error_message: null,
        input: activeFile.dto, output: null, measurements: null,
      }
      decisions.set(node.node_id, [decision])
      attempts.set(node.node_id, [attempt])
      node.status = 'RUNNING'
      node.current_attempt = 1
      publish()
      await new Promise(resolve => setTimeout(resolve, 260))

      let imageResult
      try {
        if (imageInput) imageResult = await executeImageOperation(activeFile.bytes, operation.code, graphNode.parameters)
        else data = applyOperation(operation.code, graphNode.parameters, data)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The operation failed.'
        const failureCode = imageInput && error instanceof ImageMockError ? error.code : 'INPUT_INVALID'
        Object.assign(node, { status: 'FAILED', status_reason: message })
        Object.assign(attempt, { status: 'FAILED', finished_at: now(), error_code: failureCode, safe_error_message: message })
        for (const downstream of nodes.filter(candidate => candidate.status === 'PENDING')) {
          Object.assign(downstream, { status: 'SKIPPED', status_reason: 'An upstream block failed.' })
        }
        Object.assign(run, { status: 'FAILED', finished_at: now(), error_code: failureCode, safe_error_message: message })
        publish()
        return
      }

      const isFinal = index === ordered.length - 1
      if (imageResult) {
        const {bytes,...metadata}=imageResult
        const extension=metadata.image_format==='PNG'?'.png':'.jpg'
        activeFile=imageFileFromVerified(owner,bytes,(isFinal?'result':'step-'+(index+1))+extension,metadata)
      } else activeFile = fileRecord(owner, writeCsv(data), isFinal ? 'result.csv' : 'step-' + (index + 1) + '.csv')
      storeFile(activeFile)
      const artifact = { upload: activeFile.dto, source_attempt_id: attempt.id }
      Object.assign(attempt, { status: 'SUCCEEDED', output: activeFile.dto, finished_at: now() })
      node.status = 'SUCCEEDED'
      if (isFinal) {
        results.push(artifact)
        Object.assign(run, { status: 'SUCCEEDED', finished_at: now() })
      } else intermediate_files.push(artifact)
      publish()
      if (!isFinal) await new Promise(resolve => setTimeout(resolve, 130))
    }
  }

  publish()
  void execute()
  return { owner, id, accepted, history, listeners, nodeDetail }
}

export function streamRun(request, response, run, requestUrl, currentSession, project = value => value) {
  const last = request.headers['last-event-id'] ?? requestUrl.searchParams.get('after_revision')
  const send = (name, snapshot) => response.write(
    'id: ' + snapshot.revision + '\nevent: ' + name + '\ndata: ' + JSON.stringify(project(snapshot)) + '\n\n',
  )
  response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache',
    'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' })
  response.write('retry: 750\n\n')
  const latest = run.history.at(-1)
  const revision = last === null ? null : Number(last)
  if (revision === null) send('run_snapshot', latest)
  else if (!Number.isSafeInteger(revision) || revision < 0 || revision > latest.revision) send('resync', latest)
  else for (const snapshot of run.history) {
    if (snapshot.revision > revision) send('run_snapshot', snapshot)
  }
  const listener = snapshot => send('run_snapshot', snapshot)
  run.listeners.add(listener)
  const heartbeat = setInterval(() => {
    if (!currentSession()) response.end()
    else response.write(': heartbeat\n\n')
  }, 5000)
  response.on('close', () => { clearInterval(heartbeat); run.listeners.delete(listener) })
}
