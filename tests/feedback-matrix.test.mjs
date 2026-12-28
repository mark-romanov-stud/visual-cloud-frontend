import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { fixture, installVisualFixtures, saved } from './visual/fixtures.mjs'

const origin = process.env.VCP_MOCK_PARITY_URL ?? process.env.VCP_HTTP_TEST_URL ?? process.env.VCP_TEST_URL
if (origin && !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname)) throw Error('A loopback mock-parity URL is required')
const directory = resolve('test-results/loading-errors/matrix')
const button = (page, name) => page.getByRole('button', { name, exact: true })
const workflowPath = '/workflows/' + saved.workflow.id
const launchPath = workflowPath + '/versions/' + saved.version.id + '/launch'
const run = fixture('run-metrics-late')
const runPath = '/runs/' + run.run.id
const error = (status = 503) => ({ status, json: { error: { code: status === 403 ? 'FORBIDDEN' : 'SERVICE_UNAVAILABLE', message: status === 403 ? 'Access denied.' : 'The service is temporarily unavailable.', field_errors: [] } } })

async function openProfileSave(page) {
  await button(page, 'Open ' + saved.workflow.name).waitFor()
  await button(page, 'Profile').click()
  await page.getByRole('menuitem', { name: 'Profile', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Profile', exact: true })
  await dialog.getByLabel('Display name', { exact: true }).waitFor()
  // Exercise an existing supported reset; no invented account data.
  await dialog.getByRole('button', { name: 'Reset display name', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  return dialog
}

// Only transport data and request timing are substituted. Each state mounts the
// ordinary connected React screen through the default dev:mock entry point.
const states = [
  { id: 'auth-pending', path: '/login', fixture: { guest: true }, hold: path => path === '/api/v1/auth/login', ready: async page => { await button(page, 'Fill demo data').click(); await button(page, 'Sign in').click(); await button(page, 'Signing in…').waitFor(); assert.equal(await button(page, 'Signing in…').getAttribute('aria-busy'), 'true') }, control: 'Signing in…' },
  { id: 'auth-inline-validation', path: '/login', fixture: { guest: true }, ready: async page => { await button(page, 'Sign in').click(); await page.getByText('Enter a valid email address.', { exact: true }).waitFor(); await page.getByText('Enter your password.', { exact: true }).waitFor(); for (const label of ['Email', 'Password']) { const input = page.getByLabel(label, { exact: true }); assert.equal(await input.getAttribute('aria-invalid'), 'true'); assert.ok(await input.getAttribute('aria-describedby')) } }, control: 'Sign in' },
  { id: 'profile-pending', path: '/workflows', hold: path => path === '/api/v1/auth/profile', ready: async page => { const dialog = await openProfileSave(page); await dialog.getByText('Saving profile…', { exact: true }).waitFor(); assert.equal(await dialog.getByRole('button', { name: 'Save changes', exact: true }).getAttribute('aria-busy'), 'true') }, control: 'Save changes' },
  { id: 'profile-error', path: '/workflows', response: path => path === '/api/v1/auth/profile' ? error() : null, ready: async page => { const dialog = await openProfileSave(page); await dialog.getByRole('alert').getByText('The previous save could not be confirmed. Your edits are preserved against the latest profile. Review them before saving again.', { exact: true }).waitFor(); assert.equal(await dialog.getByLabel('Display name', { exact: true }).inputValue(), '') }, control: 'Save changes', note: 'Existing profile display-name reset; 503 write response reconciles against unchanged supplied authoritative session and preserves the reset.' },
  { id: 'library-initial', path: '/workflows', hold: path => path === '/api/v1/workflows', ready: page => page.getByRole('status', { name: 'Loading your saved workflows…', exact: true }).waitFor(), control: 'New workflow' },
  { id: 'library-error', path: '/workflows', response: path => path === '/api/v1/workflows' ? error() : null, ready: page => page.getByText('Workflows could not be loaded', { exact: true }).waitFor(), control: 'Try again' },
  { id: 'library-empty', path: '/workflows', response: path => path === '/api/v1/workflows' ? { json: { items: [], next_cursor: null } } : null, ready: page => page.getByText('No workflows yet', { exact: true }).waitFor(), control: 'New workflow' },
  { id: 'library-no-results', path: '/workflows', ready: async page => { await button(page, 'Open ' + saved.workflow.name).waitFor(); await page.getByLabel('Search workflows', { exact: true }).fill('No supplied workflow matches this search'); await page.getByText('No matching workflows.', { exact: true }).waitFor() }, control: 'New workflow' },
  { id: 'archive-empty', path: '/workflows/archive', fixture: { noArchive: true }, ready: page => page.getByText('No archived workflows', { exact: true }).waitFor(), control: 'New workflow' },
  { id: 'editor-initial', path: workflowPath + '/edit', hold: path => path === '/api/v1' + workflowPath, ready: page => page.getByRole('status', { name: 'Loading the editor…', exact: true }).waitFor(), control: 'Save' },
  { id: 'editor-read-error', path: workflowPath + '/edit', response: path => path === '/api/v1' + workflowPath ? error() : null, ready: page => page.getByRole('alert').getByText('The service is temporarily unavailable.', { exact: true }).waitFor(), control: 'Try again' },
  { id: 'editor-field-error', path: '/workflows/new', ready: async page => { await button(page, 'Create').waitFor(); await button(page, 'Create').click(); const input = page.getByLabel('Workflow name', { exact: true }); await page.getByText('Enter a workflow name.', { exact: true }).last().waitFor(); assert.equal(await input.getAttribute('aria-invalid'), 'true'); assert.ok(await input.getAttribute('aria-describedby')) }, control: 'Create' },
  { id: 'launch-initial', path: launchPath, hold: path => path === '/api/v1/workflow-versions/' + saved.version.id, ready: page => page.getByRole('status', { name: 'Opening saved workflow…', exact: true }).waitFor(), control: null },
  { id: 'forecast-pending', path: launchPath, hold: path => path.endsWith('/forecasts'), upload: true, ready: page => page.getByText('Calculating estimates…', { exact: true }).waitFor(), control: 'Run workflow' },
  { id: 'forecast-error', path: launchPath, response: path => path.endsWith('/forecasts') ? error() : null, upload: true, ready: page => button(page, 'Retry forecast').waitFor(), control: 'Retry forecast' },
  { id: 'run-initial', path: runPath, hold: path => path === '/api/v1' + runPath, ready: page => page.getByRole('status', { name: 'Loading run…', exact: true }).waitFor(), control: 'Workflows' },
  { id: 'run-unavailable', path: runPath, response: path => path === '/api/v1' + runPath ? error(403) : null, ready: page => page.getByText('You do not have access to this run.', { exact: true }).waitFor(), control: 'Retry' },
  { id: 'run-results-empty', path: runPath, response: path => path === '/api/v1' + runPath ? { json: { ...run, results: [] } } : null, ready: page => page.getByText('No result files were published for this run.', { exact: true }).waitFor(), control: 'Workflows', note: 'Existing completed snapshot with an explicitly empty artifact list; run status, graph and revision unchanged.' },
  { id: 'download-pending', path: runPath, hold: path => path.endsWith('/download'), download: true, ready: async page => { await page.getByRole('region', { name: 'Results', exact: true }).getByRole('button', { name: /^Download / }).waitFor(); await page.getByRole('region', { name: 'Results', exact: true }).getByRole('button', { name: /^Download / }).click(); await page.getByText('Downloading…', { exact: true }).waitFor() }, control: /^Download / },
  { id: 'download-error', path: runPath, response: path => path.endsWith('/download') ? error() : null, download: true, ready: async page => { await page.getByRole('region', { name: 'Results', exact: true }).getByRole('button', { name: /^Download / }).waitFor(); await page.getByRole('region', { name: 'Results', exact: true }).getByRole('button', { name: /^Download / }).click(); await page.getByRole('alert').getByText('Download interrupted. Try again.', { exact: true }).waitFor() }, control: /^Download / },
  { id: 'research-bundled', path: '/research', ready: page => page.getByRole('table', { name: 'Final full-cost B1 by workload', exact: true }).waitFor(), control: 'Export B1 results', note: 'Bundled verified export is synchronous; no artificial loading or server Research route.' },
]
const viewports = [ ['desktop', 1440, 900], ['tablet', 834, 1194], ['phone', 390, 844] ]

function source() {
  return { sha: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), dirty: Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) }
}

test('Loading/error browser matrix across themes and adaptive viewports', { skip: !origin, timeout: 600_000 }, async t => {
  await mkdir(directory, { recursive: true })
  const report = { entryPoint: origin, startedAt: new Date().toISOString(), source: source(), reducedMotion: 'reduce', tablet: 'Adaptation of native desktop/phone reference families', results: [] }
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  try {
    for (const [device, width, height] of viewports.filter(([device]) => !process.env.VCP_MATRIX_DEVICE || process.env.VCP_MATRIX_DEVICE === device)) for (const theme of ['dark', 'light'].filter(theme => !process.env.VCP_MATRIX_THEME || process.env.VCP_MATRIX_THEME === theme)) for (const state of states) await t.test(`${device}/${theme}/${state.id}`, async () => {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, hasTouch: device !== 'desktop', reducedMotion: 'reduce', serviceWorkers: 'block' })
      const page = await context.newPage()
      page.setDefaultTimeout(10_000)
      const external = [], errors = [], held = Promise.withResolvers()
      const entry = { state: state.id, device, viewport: { width, height }, theme, source: report.source, syntheticFixture: true, note: state.note ?? 'Supplied visual fixture records; API-only failure/timing variant.', screenshot: resolve(directory, `${device}-${theme}-${state.id}.png`) }
      try {
        await page.clock.setFixedTime(new Date('2026-11-24T09:04:00Z'))
        page.on('pageerror', value => errors.push(String(value)))
        const supplied = await installVisualFixtures(page, origin, { run: 'run-metrics-late', ...state.fixture })
        // Registered last so this guard precedes the existing fixture handler.
        await context.route('**/*', route => {
          const url = new URL(route.request().url())
          if (url.origin !== origin) { external.push(url.origin); return route.abort() }
          return route.fallback()
        })
        await page.route('**/api/v1/**', async route => {
          const url = new URL(route.request().url()), path = url.pathname
          if (url.origin !== origin) { external.push(url.origin); return route.abort() }
          if (state.hold?.(path)) { await held.promise; return route.fallback().catch(() => {}) }
          const response = state.response?.(path)
          return response ? route.fulfill(response).catch(() => {}) : route.fallback()
        })
        await page.goto(origin + state.path)
        if (state.upload) {
          const input = page.getByRole('region', { name: 'Input file', exact: true })
          await input.locator('input[type=file]').setInputFiles({ name: 'input-valid.csv', mimeType: 'text/csv', buffer: supplied.uploadCsv })
        }
        await state.ready(page)
        await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))) })
        const geometry = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, indicators: Array.from(document.querySelectorAll('.shared-pending-indicator'), element => getComputedStyle(element).animationName) }))
        entry.geometry = geometry
        assert.ok(geometry.scrollWidth <= width + 1, 'No root horizontal overflow: ' + JSON.stringify(geometry))
        assert.ok(geometry.indicators.every(name => name === 'none'), 'Reduced motion disables spinner animation')
        if (state.control && device !== 'desktop') {
          const control = button(page, state.control).first()
          const box = await control.boundingBox()
          entry.touchControl = { name: String(state.control), box }
          assert.ok(box && box.width >= 43.5 && box.height >= 43.5, '44px touch target: ' + JSON.stringify(entry.touchControl))
        }
        assert.deepEqual(external, [], 'No external browser network attempts')
        assert.deepEqual(errors, [], 'No browser exceptions')
        assert.deepEqual(supplied.unexpected, [], 'No unavailable API contract was requested')
        await page.screenshot({ path: entry.screenshot, fullPage: true, animations: 'disabled', caret: 'hide', scale: 'css' })
        entry.status = 'passed'
      } catch (error) {
        entry.status = 'failed'
        entry.error = String(error)
        entry.external = external
        entry.browserErrors = errors
        await page.screenshot({ path: entry.screenshot, fullPage: true, animations: 'disabled', caret: 'hide', scale: 'css' }).catch(() => {})
        throw error
      } finally {
        report.results.push(entry)
        held.resolve()
        await context.close()
        await writeFile(resolve(directory, 'report.json'), JSON.stringify(report, null, 2))
      }
    })
  } finally {
    report.finishedAt = new Date().toISOString()
    await writeFile(resolve(directory, 'report.json'), JSON.stringify(report, null, 2))
    await browser.close()
  }
})
