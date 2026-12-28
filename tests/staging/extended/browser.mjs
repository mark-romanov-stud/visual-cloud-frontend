import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

export const origin = 'http://127.0.0.1:5173'
export const endpoint = path => `${origin}/api/v1${path}`
export const safeId = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
export const pathFor = version => `/workflows/${version.workflow_id}/versions/${version.id}/launch`
export const inputPicker = page => page.getByRole('region', { name: 'Input file' }).locator('input[type=file]')
export const runButton = page => page.getByRole('button', { name: 'Run workflow' })

export async function login(page, account) {
  try {
    await page.goto(origin)
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
    await page.getByLabel('Email').fill(account.email)
    await page.getByLabel('Password').fill(account.password)
    const response = page.waitForResponse(r => r.url() === endpoint('/auth/login') && r.request().method() === 'POST')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    const auth = await response
    assert.equal(auth.status(), 200)
    const payload = await auth.json()
    await page.getByRole('heading', { name: 'My workflows' }).waitFor()
    return payload.capabilities
  } catch { throw new Error('Authorized staging test account could not sign in; check staging access.') }
}

/** Browser cookies remain browser-only. No APIRequestContext, raw network traces, or auth payload logs. */
export async function json(page, path, body) {
  return page.evaluate(async ({ path, body }) => {
    const response = await fetch('/api/v1' + path, { credentials: 'include', signal: AbortSignal.timeout(15_000), ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })
    return { status: response.status, data: await response.json().catch(() => null) }
  }, { path, body })
}

export async function ownerGet(page, path) {
  const response = await json(page, path)
  assert.equal(response.status, 200, 'Owner test-account resource unavailable.')
  return response.data
}

export async function deniedStatus(page, path) {
  return page.evaluate(async path => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8_000)
    try {
      const response = await fetch('/api/v1' + path, { credentials: 'include', signal: controller.signal })
      // Do not read unexpected foreign payloads. Abort any stream after headers.
      const result = { status: response.status, contentType: response.headers.get('content-type') }
      controller.abort()
      return result
    } finally { clearTimeout(timer) }
  }, path)
}

export async function openLaunch(page, version) {
  await page.goto(origin + pathFor(version))
  await page.getByRole('heading', { name: 'Input file' }).waitFor()
}

export async function terminal(page, expected) {
  await page.getByRole('status', { name: 'Run status' }).getByText(expected === 'Succeeded' ? 'Completed' : expected, { exact: true }).waitFor({ timeout: 120_000 })
}

export async function fileBytes(page, region, file) {
  assert.ok(file.availability.can_download)
  const button = page.getByRole('region', { name: region }).getByRole('button', { name: `Download ${file.original_name}`, exact: true })
  const outcome = Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.waitForResponse(response => response.url() === endpoint(`/uploads/${file.id}/download`) && response.request().method() === 'GET')])
  const [[artifact, response]] = await Promise.all([outcome, button.click()])
  assert.equal(response.status(), 200)
  assert.equal(artifact.suggestedFilename(), file.original_name)
  const bytes = await readFile(await artifact.path())
  assert.equal(bytes.length, file.size_bytes)
  return { bytes, contentType: response.headers()['content-type'], filename: artifact.suggestedFilename() }
}

export async function uploadAndForecast(page, input) {
  const pending = page.waitForResponse(response => response.url() === endpoint('/uploads') && response.request().method() === 'POST')
  const [uploaded] = await Promise.all([pending, inputPicker(page).setInputFiles(input)])
  const upload = { status: uploaded.status(), data: await uploaded.json() }
  return upload
}

export async function recordErrorUI(page) {
  const alert = page.getByRole('region', { name: 'Input file' }).getByRole('alert')
  await alert.waitFor()
  assert.ok(await runButton(page).isDisabled(), 'Rejected input must not permit execution.')
  return alert.innerText()
}

/** Durable intent capture: a failed/restarted harness must recover, never issue a fresh duplicate request. */
export async function acceptRun(page, version, label, evidence) {
  const previous = evidence.journal[label]
  if (previous?.runId) {
    assert.equal(previous.versionId, version.id)
    await page.goto(origin + `/runs/${previous.runId}`)
    return { id: previous.runId, resumed: true }
  }
  if (previous?.requestKey) {
    assert.equal(previous.versionId, version.id)
    const lookup = await json(page, `/workflow-versions/${version.id}/runs/by-request/${previous.requestKey}`)
    assert.equal(lookup.status, 200, 'Prior run intent remains unconfirmed; stop rather than duplicate it.')
    const id = lookup.data.run_id
    assert.ok(safeId(id), 'Recovery did not return a run ID.')
    evidence.update(label, { runId: id })
    await page.goto(origin + `/runs/${id}`)
    return { id, resumed: true }
  }
  const capture = request => {
    if (request.url() !== endpoint('/runs') || request.method() !== 'POST') return
    const payload = request.postDataJSON()
    evidence.update(label, { versionId: payload.workflow_version_id, requestKey: payload.request_key })
  }
  page.on('request', capture)
  try {
    const accepted = page.waitForResponse(r => r.url() === endpoint('/runs') && r.request().method() === 'POST')
    const [response] = await Promise.all([accepted, runButton(page).click({ timeout: 45_000 })])
    assert.equal(response.status(), 201)
    const id = (await response.json()).run_id
    assert.ok(safeId(id))
    assert.equal(response.request().postDataJSON().workflow_version_id, version.id)
    evidence.update(label, { runId: id })
    return { id, resumed: false }
  } finally { page.off('request', capture) }
}

export async function recoverSave(page, label, evidence) {
  const prior = evidence.journal[label]
  if (prior?.versionId) return ownerGet(page, `/workflow-versions/${prior.versionId}`)
  if (!prior?.requestKey) return null
  const lookup = await json(page, `/workflow-saves/${prior.requestKey}`)
  assert.equal(lookup.status, 200, 'Prior save intent remains unconfirmed; stop instead of creating another version.')
  const id = lookup.data?.result?.version?.id ?? lookup.data?.version?.id
  assert.ok(safeId(id), 'Save recovery did not return a published version.')
  evidence.update(label, { versionId: id })
  return ownerGet(page, `/workflow-versions/${id}`)
}

export async function publishPngVersion(page, previous, evidence, baseOrigin = origin) {
  assert.match(baseOrigin, /^http:\/\/127\.0\.0\.1:\d+$/, 'Use the local connected frontend.')
  const recovered = await recoverSave(page, 'pngSave', evidence)
  if (recovered) return recovered
  const workflow = await ownerGet(page, `/workflows/${previous.workflow_id}`)
  assert.equal(workflow.latest_version.id, previous.id, 'The fixture workflow now has a newer published version; request approval before changing it.')
  await page.goto(baseOrigin + `/workflows/${previous.workflow_id}/edit`)
  await page.getByRole('region', { name: 'Workflow graph' }).waitFor()
  const exportSettings = page.getByRole('button', { name: 'Configure Export image', exact: true })
  await exportSettings.click()
  const settings = page.getByRole('dialog', { name: 'Block settings' })
  await settings.waitFor()
  await settings.getByRole('combobox',{name:'Output format',exact:true}).click()
  await page.getByRole('option',{name:'PNG',exact:true}).click()
  assert.equal(await settings.getByLabel('Quality', { exact: true }).count(), 0)
  await settings.getByRole('button', { name: 'Done', exact: true }).click()
  await settings.waitFor({ state: 'hidden' })
  const endpointUrl = baseOrigin + `/api/v1/workflows/${previous.workflow_id}/versions`
  const capture = request => {
    if (request.url() === endpointUrl && request.method() === 'POST') evidence.update('pngSave', { requestKey: request.postDataJSON().request_key })
  }
  page.on('request', capture)
  try {
    const pending = page.waitForResponse(response => response.url() === endpointUrl && response.request().method() === 'POST')
    const [response] = await Promise.all([pending, page.getByRole('button', { name: 'Save', exact: true }).click()])
    assert.equal(response.status(), 201)
    const result = await response.json()
    assert.ok(safeId(result.version.id))
    evidence.update('pngSave', { versionId: result.version.id })
    const graph = response.request().postDataJSON().graph
    const byCode = Object.fromEntries(graph.nodes.map(node => [previous.operations.find(op => op.id === node.operation_version_id)?.code, node.parameters]))
    assert.deepEqual(byCode, { resize: { max_width: 800, max_height: 600 }, export: { format: 'PNG' } })
    assert.equal(graph.edges.length, 1)
    await page.waitForURL(baseOrigin + '/workflows')
    await page.getByRole('heading', { name: 'My workflows' }).waitFor()
    return ownerGet(page, `/workflow-versions/${result.version.id}`)
  } finally { page.off('request', capture) }
}
