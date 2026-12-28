import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { repo, profiles, localOrigin, ownerCredentials, installReadOnlyGuard,
  sanitize, screenshot, writeReport } from './adaptive/environment.mjs'
import { tabTo, focusRestored, noDocumentOverflow, touchTargets, login, readOnlyDownload } from './adaptive/checks.mjs'

const enabled = process.env.VCP_BE09_ADAPTIVE === '1'
const seededName = process.env.VCP_STAGING_WORKFLOW ?? 'Local smoke CSV'

function makeStep(result, account) {
  return async function step(name, operation, critical = false) {
    const entry = { name, status: 'running' }
    result.checks.push(entry)
    try {
      const evidence = await operation()
      entry.status = 'pass'
      if (evidence !== undefined) entry.evidence = evidence
      return evidence
    } catch (error) {
      entry.status = 'fail'
      entry.error = sanitize(error, account)
      if (error?.evidence !== undefined) entry.evidence = error.evidence
      if (critical) throw new Error('Cannot continue after ' + name)
    }
  }
}

async function workflowOpenButton(page) {
  const button = page.getByRole('button', { name: `Open ${seededName}`, exact: true })
  await page.getByRole('table', { name: 'Saved workflows' }).or(page.getByRole('list', { name: 'Saved workflows' })).waitFor()
  for (let i = 0; i < 5 && await button.count() === 0; i++) {
    const more = page.getByRole('button', { name: 'Load more', exact: true })
    if (!await more.isVisible()) break
    const response = page.waitForResponse(r => r.url().includes('/api/v1/workflows') && r.request().method() === 'GET')
    await more.click()
    assert.equal((await response).status(), 200)
    await page.waitForTimeout(100)
  }
  await button.waitFor()
  assert.equal(await button.count(), 1, 'Expected exactly one seeded CSV workflow.')
  return button
}

async function runProfile(browser, profile, account, origin, report) {
  const result = {
    id: profile.id, viewport: profile.viewport, hasTouch: profile.hasTouch, existingRun: profile.run,
    checks: [], screenshots: [], blockedRequests: [],
  }
  report.profiles.push(result)
  const { viewport, hasTouch, isMobile } = profile
  const context = await browser.newContext({ viewport, hasTouch, isMobile, deviceScaleFactor: 1, acceptDownloads: true })
  const step = makeStep(result, account)
  let page
  async function capture(label) {
    result.screenshots.push(await screenshot(page, profile.id, label))
  }
  const overflow = () => noDocumentOverflow(page, viewport.width)
  try {
    await installReadOnlyGuard(context, origin, result.blockedRequests)
    page = await context.newPage()
    page.setDefaultTimeout(20_000)
    await step('Sign in and labelled credential fields', () => login(page, account, origin), true)

    const nav = page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'My workflows', exact: true })
    await step('Saved workflows overflow', overflow)
    await step('Workspace navigation Tab focus', () => tabTo(page, nav))
    let open
    await step('Seeded saved CSV workflow available', async () => { open = await workflowOpenButton(page) }, true)
    await step('Saved workflow touch targets', () => touchTargets(page, [['My workflows', nav], ['Open workflow', open]], hasTouch))
    await step('Saved workflow Tab focus', () => tabTo(page, open))
    await step('Workflow list evidence', () => capture('01-workflow-list'))
    await step('Open exact saved version via Enter', async () => {
      await open.press('Enter')
      await page.getByRole('heading', { name: 'Prepare a new run', exact: true }).waitFor()
      const path = new URL(page.url()).pathname
      assert.match(path, /^\/workflows\/[^/]+\/versions\/[^/]+\/launch$/)
      await page.getByRole('region', { name: 'Saved workflow' }).getByRole('heading', { name: seededName, exact: true }).waitFor()
      return { versionPath: path }
    }, true)

    const input = page.getByRole('region', { name: 'Input file' })
    const choose = input.getByRole('button', { name: 'Choose CSV', exact: true })
    const settings = page.getByRole('region', { name: 'Run settings' })
    const priority = settings.getByRole('button', { name: /Priority.*Balanced/i })
    const run = settings.getByRole('button', { name: 'Run workflow', exact: true })
    await step('Launch field names and Run blocked without valid input', async () => {
      await choose.waitFor()
      await priority.waitFor()
      assert.equal(await input.locator('input[type=file]').count(), 1)
      assert.ok(await run.isDisabled())
      return { inputRegion: 'Input file', chooseAction: 'Choose CSV', runDisabled: true }
    }, true)
    await step('Launch overflow', overflow)
    await step('Launch touch targets', () => touchTargets(page,
      [['Choose CSV', choose], ['Priority', priority], ['Run workflow', run]], hasTouch))
    await step('Launch evidence', () => capture('02-launch'))
    await step('File chooser Tab focus', () => tabTo(page, choose))
    await step('Enter opens picker and invalid extension displays field error locally', async () => {
      const waiting = page.waitForEvent('filechooser')
      await choose.press('Enter')
      const picker = await waiting
      await picker.setFiles({ name: 'adaptive-invalid-extension.txt', mimeType: 'text/plain', buffer: Buffer.from('local validation only') })
      const error = input.getByRole('alert').getByText('Choose a file with the .csv extension.', { exact: true })
      await error.waitFor()
      assert.ok(await run.isDisabled())
      assert.equal(result.blockedRequests.length, 0, 'Unexpected attempt to send a mutation.')
      return { pickerOpened: true, errorInInputRegion: true, runDisabled: true, uploadSent: false }
    })
    await step('Launch invalid-field overflow', overflow)
    await step('Field validation evidence', () => capture('03-invalid-field'))
    await step('Priority Tab focus', () => tabTo(page, priority))
    await step('Enter opens priority menu; Escape restores focus', async () => {
      await priority.press('Enter')
      const menu = page.getByRole('menu', { name: 'Run mode' })
      await menu.waitFor()
      assert.equal(await menu.getByRole('menuitemradio').count(), 3)
      await page.keyboard.press('Escape')
      await menu.waitFor({ state: 'hidden' })
      return { choices: 3, ...(await focusRestored(priority)) }
    })

    await step('Open prior successful IMAGE staging run (read only)', async () => {
      await page.goto(origin + '/runs/' + profile.run)
      await page.getByRole('status', { name: 'Run status' }).getByText('Completed', { exact: true }).waitFor()
      await page.getByRole('region', { name: 'Saved workflow graph' }).waitFor()
      await page.getByRole('region', { name: 'Run activity' }).waitFor()
      await page.getByRole('region', { name: 'Results', exact: true }).waitFor()
      assert.equal(new URL(page.url()).pathname, '/runs/' + profile.run)
      return { runStatus: 'Succeeded', existingRun: profile.run }
    }, true)
    const activity = page.getByRole('region', { name: 'Run activity' })
    await activity.locator('.run-summary-details > summary').click()
    const inspect = page.locator('[data-run-node]:visible,[data-mobile-run-node]:visible').first()
    const download = page.getByRole('region', { name: 'Results', exact: true }).getByRole('button', { name: /^Download / })
    await step('Terminal run overflow', overflow)
    await step('Terminal run actions and download availability', async () => {
      await inspect.waitFor()
      await download.waitFor()
      assert.equal(await download.count(), 1)
      assert.ok(await download.isEnabled())
      return { inspectAvailable: true, downloadEnabled: true }
    }, true)
    await step('Run touch targets', () => touchTargets(page,
      [['Inspect block', inspect], ['Download result', download]], hasTouch))
    await step('Terminal run evidence', () => capture('04-terminal-run'))
    await step('Inspect Tab focus', () => tabTo(page, inspect))
    await step('Open block Inspect via Enter; live details available', async () => {
      const details = page.waitForResponse(r => r.url().startsWith(origin + '/api/v1/runs/' + profile.run + '/nodes/') && r.request().method() === 'GET')
      await inspect.press('Enter')
      await page.getByRole('region', { name: 'Inspect block', exact: true }).waitFor()
      assert.equal((await details).status(), 200)
      await page.getByRole('region', { name: /^Execution attempt [0-9]+$/ }).waitFor()
      return { detailsHttpStatus: 200 }
    }, true)
    const back = page.getByRole('button', { name: 'Back to run', exact: true })
    await step('Inspect overflow', overflow)
    await step('Inspect touch target', () => touchTargets(page, [['Back to run', back]], hasTouch))
    await step('Inspect evidence', () => capture('05-inspect'))
    await step('Escape returns to run and restores Inspect focus', async () => {
      await back.waitFor()
      // The Inspect page focuses its Back button on mount; use Escape from the page.
      await back.press('Escape')
      await inspect.waitFor()
      return focusRestored(inspect)
    }, true)
    await step('Download Tab focus', () => tabTo(page, download))
    await step('Download existing artifact by read-only HTTP GET', () => readOnlyDownload(page, download, origin))
    await step('No prohibited requests', () => {
      assert.deepEqual(result.blockedRequests, [], 'Prohibited request attempted; it was blocked.')
      return { loginException: true, mutations: 0 }
    })
  } catch (error) {
    result.stopped = sanitize(error, account)
  } finally {
    await context.close()
    result.status = !result.stopped && !result.blockedRequests.length && result.checks.every(c => c.status === 'pass') ? 'pass' : 'fail'
  }
}

test('BE-09 adaptive staging acceptance (opt-in, read only)', { skip: !enabled, timeout: 240_000 }, async () => {
  const report = {
    generatedAt: new Date().toISOString(),
    scope: 'Connected staging, existing saved CSV and previously completed IMAGE runs; no new run, upload, save, logout, mock or cloud mutation. Login is the only permitted POST.',
    frontendSha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(),
    backendSha: process.env.VCP_BE09_BACKEND_SHA ?? null,
    executorSha: process.env.VCP_BE09_EXECUTOR_SHA ?? null,
    environment: process.env.VCP_BE09_PROFILE ?? null,
    browser: null, origin: null, profiles: [],
  }
  let browser, account
  try {
    assert.ok(profiles.every(p => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(p.run ?? '')),
      'Supply the two completed synthetic IMAGE run IDs via VCP_BE09_IMAGE_RUN_A and VCP_BE09_IMAGE_RUN_B.')
    report.origin = localOrigin()
    account = await ownerCredentials()
    browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
    report.browser = 'Chromium ' + browser.version()
    for (const profile of profiles) await runProfile(browser, profile, account, report.origin, report)
  } catch (error) {
    report.fatal = sanitize(error, account)
  } finally {
    await browser?.close()
    report.status = !report.fatal && report.profiles.length === profiles.length &&
      report.profiles.every(profile => profile.status === 'pass') ? 'pass' : 'fail'
    await writeReport(report)
  }
  assert.equal(report.status, 'pass', 'Adaptive acceptance incomplete; see sanitized test-results/be09/adaptive/result.json.')
})
