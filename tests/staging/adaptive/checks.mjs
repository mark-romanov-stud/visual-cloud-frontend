import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

export async function styleOf(target) {
  return target.evaluate(el => {
    const css = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    return {
      focused: document.activeElement === el,
      focusVisible: el.matches(':focus-visible'),
      visible: box.width > 0 && box.height > 0 && box.right > 0 && box.left < innerWidth &&
        box.bottom > 0 && box.top < innerHeight,
      outlineStyle: css.outlineStyle, outlineWidth: css.outlineWidth, outlineColor: css.outlineColor,
      shadow: css.boxShadow, background: css.backgroundColor, border: css.borderColor,
    }
  })
}

/** Exercise Tab, not programmatic focus; check both the focus state and a computed indicator. */
export async function tabTo(page, target) {
  assert.equal(await target.count(), 1, 'Expected one labelled keyboard target.')
  assert.ok(await target.isVisible(), 'Keyboard target must be visible.')
  const baseline = await styleOf(target)
  let steps = 0
  for (; steps < 150; steps++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate(el => el === document.activeElement)) break
  }
  assert.ok(steps < 150, 'Tab could not reach the control.')
  await page.waitForTimeout(120)
  const focus = await styleOf(target)
  const outline = !['none', 'hidden'].includes(focus.outlineStyle) && parseFloat(focus.outlineWidth) > 0 &&
    !['transparent', 'rgba(0, 0, 0, 0)'].includes(focus.outlineColor)
  const changedShadow = focus.shadow !== 'none' && focus.shadow !== baseline.shadow
  const changedColor = focus.background !== baseline.background || focus.border !== baseline.border
  const evidence = { tabSteps: steps + 1, focused: focus.focused, focusVisible: focus.focusVisible,
    visibleInViewport: focus.visible, outline: focus.outlineWidth + ' ' + focus.outlineStyle,
    outlineColor: focus.outlineColor, changedShadow, changedColor }
  if (!(focus.focused && focus.focusVisible && focus.visible && (outline || changedShadow || changedColor))) {
    throw Object.assign(new Error('Tab focus must be visible in the viewport with a computed indicator.'), { evidence })
  }
  return evidence
}

export async function focusRestored(target) {
  await target.page().waitForFunction(el => el === document.activeElement, await target.elementHandle())
  const focus = await styleOf(target)
  assert.ok(focus.focused && focus.visible, 'Escape must restore focus to the visible trigger.')
  return { restored: true, focusVisible: focus.focusVisible }
}

export async function noDocumentOverflow(page, expectedWidth) {
  const sizes = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return { viewport: innerWidth, client: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth, body: document.body.scrollWidth }
  })
  if (Math.abs(sizes.viewport - expectedWidth) > 1 || Math.max(sizes.document, sizes.body) > sizes.client + 1) {
    throw Object.assign(new Error('Unexpected CSS viewport or horizontal document overflow.'), { evidence: sizes })
  }
  return sizes
}

/** Report bounds of essential interactive controls, not third-party/non-actionable chrome. */
export async function touchTargets(page, entries, enabled) {
  const coarsePointer = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  if (!enabled) return { applicable: false, coarsePointer }
  assert.ok(coarsePointer, 'Expected a coarse-pointer viewport.')
  const measured = []
  for (const [label, target] of entries) {
    assert.equal(await target.count(), 1, 'Expected one control: ' + label)
    const box = await target.boundingBox()
    assert.ok(box, 'Missing bounds for ' + label)
    measured.push({ label, width: Math.round(box.width * 10) / 10, height: Math.round(box.height * 10) / 10 })
  }
  const undersized = measured.filter(box => box.width < 43.9 || box.height < 43.9)
  // 0.1px tolerance for fractional browser layout; no relaxed touch-target threshold.
  const evidence = { applicable: true, coarsePointer, measured, undersized }
  if (undersized.length) throw Object.assign(new Error('Essential controls below 44 × 44 CSS px.'), { evidence })
  return evidence
}

export async function login(page, account, origin) {
  await page.goto(origin)
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  assert.equal(await page.getByText('Local demo', { exact: true }).count(), 0, 'Use the connected staging frontend, never the demo mock.')
  const email = page.getByLabel('Email', { exact: true })
  const password = page.getByLabel('Password', { exact: true })
  assert.equal(await email.count(), 1)
  assert.equal(await password.count(), 1)
  assert.equal(await email.getAttribute('type'), 'email')
  assert.equal(await password.getAttribute('type'), 'password')
  await email.fill(account.email)
  await password.fill(account.password)
  const accepted = page.waitForResponse(r => r.url() === origin + '/api/v1/auth/login' && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const response = await accepted
  assert.equal(response.status(), 200, 'Staging login must succeed.')
  const { capabilities } = await response.json()
  assert.ok(capabilities?.supported_input_kinds?.includes('IMAGE'), 'BE-09 acceptance requires the connected IMAGE-capable staging API.')
  await page.getByRole('heading', { name: 'My workflows' }).waitFor()
  assert.equal(await page.getByText('Local demo', { exact: true }).count(), 0)
  return { emailLabel: true, passwordLabel: true, loginHttpStatus: 200, inputKinds: capabilities.supported_input_kinds }
}

export async function readOnlyDownload(page, button, origin) {
  assert.ok(await button.isEnabled(), 'Expected downloadable existing result.')
  const download = page.waitForEvent('download', { timeout: 30_000 })
  const response = page.waitForResponse(r => {
    const url = new URL(r.url())
    return url.origin === origin && /^\/api\/v1\/uploads\/[^/]+\/download$/.test(url.pathname) && r.request().method() === 'GET'
  }, { timeout: 30_000 })
  await button.click()
  const [artifact, http] = await Promise.all([download, response])
  assert.equal(http.status(), 200)
  const bytes = await readFile(await artifact.path())
  assert.ok(bytes.length > 0, 'Existing result downloaded no bytes.')
  return { status: 200, suggestedFilename: artifact.suggestedFilename(), bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex') }
}
