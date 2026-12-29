import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'

const read = name => readFile(new URL(`../fixtures/${name}`, import.meta.url))
const digest = value => createHash('sha256').update(value).digest('hex')

// Pin the handoff so changed evidence cannot silently be called the verified result.
test('Research published exports match the handoff, with separate phase counts and unrounded B1 outcomes', async () => {
  const observedBytes = await read('research-observed.json')
  const b1Bytes = await read('research-b1-full-cost.json')
  assert.equal(digest(observedBytes), 'f3de248b0d389ab392f2e1bd15f15e94238cc891c2d006b11443cadbd2981282')
  assert.equal(digest(b1Bytes), '0f8ef535fbc3d5e4370bf07889a3d94318b9a60e54377c73d1c37a8d5b4f77ce')
  const observed = JSON.parse(observedBytes)
  const b1 = JSON.parse(b1Bytes)
  assert.equal(observed.dataOrigin, 'REAL_MEASUREMENT')
  assert.deepEqual(observed.datasets.map(dataset => dataset.scenario), ['CSV', 'IMAGE'])
  for (const dataset of observed.datasets) {
    const counts = phase => {
      const rows = dataset.rows.filter(row => row.split === phase)
      return [rows.length, rows.reduce((total, row) => total + row.trials, 0)]
    }
    assert.deepEqual(counts('EVALUATION'), [24, 240])
    assert.deepEqual(counts('CALIBRATION'), [6, 30])
    assert.ok(dataset.rows.every(row => row.timeSampleCount <= row.trials && row.costSampleCount <= row.trials))
  }
  assert.equal(b1.dataOrigin, 'REAL_MEASUREMENT')
  assert.equal(b1.threshold, 1.2)
  assert.deepEqual([b1.confirmed, b1.required, b1.workloads, b1.passed], [6, 6, 8, true])
  assert.equal(b1.rows.filter(row => row.status === 'CONFIRMED' && row.timeRatio <= b1.threshold && typeof row.costRatioUpper === 'number' && row.costRatioUpper <= b1.threshold).length, b1.confirmed)
  assert.equal(b1.rows.filter(row => row.status === 'COST_UNCONFIRMED' && row.costRatioUpper === null).length, 1)
  assert.equal(b1.rows.filter(row => row.status === 'TIME_FAILED' && row.timeRatio > b1.threshold).length, 1)
})

const origin = process.env.VCP_HTTP_TEST_URL

async function selectField(page, name, option, keyboard = false) {
  const field = page.getByRole('combobox', {name, exact:true})
  if (keyboard) { await field.focus(); await page.keyboard.press('Space') } else await field.click()
  const choice = page.getByRole('option', {name:option, exact:true})
  await choice.waitFor()
  if (keyboard) { await choice.focus(); await page.keyboard.press('Enter') } else await choice.click()
  await choice.waitFor({state:'hidden'})
  assert.equal((await field.textContent()).trim(),option)
}


test('HTTP Research: final full-cost and historical CSV/IMAGE phases are separate, no synthetic detail or Research API', { skip: !origin }, async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.VCP_CHROMIUM_EXECUTABLE })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const fixtures = JSON.parse(await read('ui-scenarios.json'))
  const session = fixtures.scenarios.find(item => item.id === 'session-active').response
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json: session,
    headers: { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' } }))
  const requests = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/v1/research')) requests.push(request.url())
  })
  await page.goto(origin + '/research')
  await page.getByRole('heading', { name: 'Research', exact: true }).waitFor()
  await page.getByText('Target met', { exact: true }).waitFor()
  const b1 = page.getByRole('table', { name: 'Final full-cost B1 by workload' })
  assert.equal(await b1.getByRole('row').count(), 9)
  assert.deepEqual((await b1.getByRole('columnheader').allTextContents()).slice(0,2), ['Format','Workload'])
  const firstB1Row = b1.getByRole('row').nth(1)
  const initialRowColor = await firstB1Row.evaluate(row => getComputedStyle(row).backgroundColor)
  await firstB1Row.getByRole('cell',{name:'CSV',exact:true}).hover()
  assert.notEqual(await firstB1Row.evaluate(row=>getComputedStyle(row).backgroundColor),initialRowColor,'Hover highlights the complete data row')
  await firstB1Row.getByRole('rowheader').click()
  const firstReview = firstB1Row.getByRole('button')
  assert.equal(await firstReview.getAttribute('aria-expanded'),'true')
  await firstReview.click()
  assert.equal(await firstReview.getAttribute('aria-expanded'),'false')
  assert.equal(await b1.getByText('Confirmed', { exact: true }).count(), 6)
  assert.equal(await b1.getByText('Cost unverified', { exact: true }).count(), 1)
  assert.equal(await b1.getByText('Time exceeded', { exact: true }).count(), 1)
  assert.equal(await b1.getByText('Not confirmed', { exact: true }).count(), 2)
  assert.ok(await b1.getByText('1.1997×', { exact: true }).count())
  const formats = page.getByRole('group', {name:'Filter B1 by format'})
  await formats.getByRole('button', {name:'Image', exact:true}).click()
  assert.equal(await b1.getByRole('row').count(), 5)
  const imageReview = b1.getByRole('button', { name: /^Review IMAGE/ }).first()
  await imageReview.focus()
  await page.keyboard.press('Space')
  const inlineImage = page.getByRole('region', {name:'IMAGE · Small / Isolated'})
  await inlineImage.getByText(/Both ratios met the 1.20× limit/).waitFor()
  await inlineImage.locator('details > summary').click()
  await inlineImage.getByText('Published workload-level evidence. Individual runs are not available in this export.').waitFor()
  await imageReview.focus()
  assert.equal(await imageReview.getAttribute('aria-expanded'), 'true')
  await page.keyboard.press('Space')
  await inlineImage.waitFor({state:'hidden'})
  assert.equal(await imageReview.evaluate(element=>element===document.activeElement), true)
  const b1Download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export B1 results' }).click()
  const b1Export = JSON.parse(await readFile(await (await b1Download).path(), 'utf8'))
  assert.equal(b1Export.confirmed, 6)
  assert.equal(b1Export.selection.inputKind, 'IMAGE')
  assert.equal(b1Export.rows.length, 4)
  assert.ok(b1Export.rows.every(row => row.scenario === 'IMAGE'))
  await formats.getByRole('button',{name:'All',exact:true}).click()
  await page.getByRole('button',{name:'Review 2',exact:true}).click()
  assert.equal(await b1.getByRole('row').count(),3)
  await page.getByRole('button',{name:'Show all',exact:true}).click()
  const csvReview = b1.getByRole('button',{name:'Review CSV Small / Grouped',exact:true})
  await csvReview.click()
  const csvEvidence = page.getByRole('region',{name:'CSV · Small / Grouped'})
  await csvEvidence.getByText('Evidence · Small CSV spaced live series',{exact:true}).waitFor()
  await csvEvidence.locator('details > summary').click()
  assert.ok(await csvEvidence.getByText('1.0095399618401526',{exact:true}).isVisible())
  assert.ok(await csvEvidence.getByText('1.1843110707359807',{exact:true}).isVisible())
  await csvReview.click()
  await page.getByText('Methodology', {exact:true}).click()
  await page.getByText('Full accounting includes compute, paid Worker idle, network, monitoring and storage.', {exact:false}).waitFor()

  const historicalTab = page.getByRole('button',{name:'Historical model',exact:true})
  await historicalTab.focus()
  await page.keyboard.press('Enter')
  assert.equal(await historicalTab.evaluate(element=>element===document.activeElement),true)
  const historical = page.getByRole('table', { name: 'Historical comparison by execution mode' })
  const mode = name => historical.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) })
  await page.getByText(/24 conditions · 240 of 240 runs verified/).waitFor()
  await selectField(page,'Workload','Large / Grouped',true)
  assert.deepEqual((await mode('Worker only').getByRole('cell').allTextContents()).slice(0,2), ['18.352 s','$0.004828385'])
  await mode('Worker only').getByRole('rowheader').click()
  assert.equal(await mode('Worker only').getByRole('button',{name:'Review Worker only evidence'}).getAttribute('aria-expanded'),'true')
  assert.deepEqual(await page.getByRole('region',{name:'Worker only evidence'}).locator('dl[aria-label="Aggregate metrics"] dd').allTextContents(), ['15','15','15','0 / 0','18352','15','0.004828385','15'])
  await selectField(page,'Input format','Image')
  await page.getByText('BE-12 IMAGE v2 observed', { exact: true }).waitFor()
  await selectField(page,'Workload','Large / Grouped')
  assert.deepEqual((await mode('Auto balanced').getByRole('cell').allTextContents()).slice(0,2), ['4.789 s','$0.000113033'])
  await mode('Auto balanced').getByRole('button',{name:'Review Auto balanced evidence'}).click()
  assert.deepEqual(await page.getByRole('region',{name:'Auto balanced evidence'}).locator('dl[aria-label="Aggregate metrics"] dd').allTextContents(), ['15','15','15','0 / 0','0 / 0','4789','15','0.000113033','15'])
  await page.getByRole('button',{name:'B1 results',exact:true}).click()
  await historicalTab.click()
  assert.equal((await page.getByRole('combobox',{name:'Input format',exact:true}).textContent()).trim(),'Image')
  assert.equal((await page.getByRole('combobox',{name:'Workload',exact:true}).textContent()).trim(),'Large / Grouped')
  await page.getByLabel('Include Fargate').uncheck()
  assert.equal(await mode('Fargate only').count(), 0)
  const historicalDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export comparison' }).click()
  const historicalExport = JSON.parse(await readFile(await (await historicalDownload).path(), 'utf8'))
  assert.deepEqual(historicalExport.selection, {scenario:'IMAGE',phase:'EVALUATION',workload:'LARGE / GROUPED',includeFargate:false})
  assert.equal(historicalExport.rows.length, 5)
  assert.ok(historicalExport.rows.every(row => row.mode !== 'FARGATE_ONLY' && row.split === 'EVALUATION'))
  await page.getByLabel('Include Fargate').check()

  await selectField(page,'Phase','Calibration')
  await page.getByText(/6 conditions · 30 of 30 runs verified/).waitFor()
  await page.getByRole('combobox',{name:'Workload',exact:true}).click()
  assert.equal(await page.getByRole('option').count(),2)
  await page.keyboard.press('Escape')
  assert.equal(await historical.getByText('No records in this workload and phase', { exact: true }).count(), 3)
  assert.equal(await page.getByRole('button', { name: 'Trial details' }).count(), 0)
  assert.equal(await page.getByText('Synthetic examples · illustrative values', { exact: true }).count(), 0)
  assert.deepEqual(requests, [])
  for (const viewport of [{ width: 390, height: 844 }, { width: 834, height: 1194 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `Page overflow at ${viewport.width}px`)
    assert.ok(await page.getByLabel('Phase').isVisible())
    assert.ok(await page.getByRole('link', { name: 'Research', exact: true }).isVisible())
  }
})

// Text tabs retain their underline, not MUI primary-tinted hover fill.
test('HTTP Research: dataset and format hover follow neutral selection in both themes', {skip:!origin}, async t=>{
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(()=>browser.close())
  const fixture=JSON.parse(await read('ui-scenarios.json'))
  const session=fixture.scenarios.find(item=>item.id==='session-active').response
  for(const colorScheme of ['light','dark']) {
    const page=await browser.newPage({viewport:{width:1440,height:900},colorScheme,reducedMotion:'reduce'})
    try {
      await page.route('**/api/v1/auth/session',route=>route.fulfill({json:session,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'}}))
      await page.goto(origin+'/research')
      const tabs=page.getByRole('group',{name:'Research dataset'})
      const active=tabs.getByRole('button',{name:'B1 results',exact:true})
      const inactive=tabs.getByRole('button',{name:'Historical model',exact:true})
      await active.waitFor()
      assert.equal(await page.locator('html').getAttribute('data-theme'),colorScheme)
      const colors=await active.evaluate(button=>{
        const style=getComputedStyle(button)
        const probe=document.createElement('span')
        button.append(probe)
        probe.style.color='var(--hover)'
        const neutral=getComputedStyle(probe).color
        probe.style.color='var(--selected)'
        const selected=getComputedStyle(probe).color
        probe.style.color='var(--text)'
        const text=getComputedStyle(probe).color
        probe.remove()
        return {underline:style.borderBottomColor,neutral,selected,text}
      })
      for(const tab of [active,inactive]) {
        await tab.hover()
        const handle=await tab.elementHandle()
        await page.waitForFunction(({button,text})=>{const style=getComputedStyle(button);return style.backgroundColor==='rgba(0, 0, 0, 0)'&&style.color===text},{button:handle,text:colors.text})
        assert.equal(await tab.evaluate(button=>getComputedStyle(button).borderBottomColor),tab===active?colors.underline:'rgba(0, 0, 0, 0)')
      }
      const segment=page.getByRole('group',{name:'Filter B1 by format'})
      const selected=segment.getByRole('button',{name:'All',exact:true})
      const other=segment.getByRole('button',{name:'CSV',exact:true})
      assert.notEqual(colors.selected,colors.neutral,'Selected and hover tokens remain distinct')
      assert.equal(await selected.getAttribute('aria-pressed'),'true')
      assert.equal(await other.getAttribute('aria-pressed'),'false')
      for(const [button,expected] of [[selected,colors.selected],[other,colors.neutral]]) {
        await button.hover()
        const handle=await button.elementHandle()
        await page.waitForFunction(({button,expected})=>getComputedStyle(button).backgroundColor===expected,{button:handle,expected},{timeout:2000})
      }
      assert.equal(await selected.evaluate(button=>getComputedStyle(button).backgroundColor),colors.selected)
      await inactive.focus()
      const focus=await inactive.evaluate(button=>{const style=getComputedStyle(button);return {width:style.outlineWidth,style:style.outlineStyle}})
      assert.deepEqual(focus,{width:'2px',style:'solid'})
      await page.keyboard.press('Enter')
      assert.equal(await inactive.getAttribute('aria-pressed'),'true')
      await page.waitForFunction(({button,underline})=>getComputedStyle(button).borderBottomColor===underline,{button:await inactive.elementHandle(),underline:colors.underline})
    } finally {await page.close()}
  }
})

async function readEvidenceCsv(file) {
  // Both published evidence tables contain scalar fields with no quoted commas.
  const text = await readFile(new URL('./research-evidence/' + file, import.meta.url), 'utf8')
  const [header, ...rows] = text.trim().split(/\r?\n/).map(line => line.split(','))
  return rows.map(fields => Object.fromEntries(header.map((name, i) => [name, fields[i]])))
}

test('US21.1: group settings in detail and downloaded JSON match 8 B1 and 48 historical source rows', {skip:!origin}, async t => {
  const b1Source = await readEvidenceCsv('B1_8.csv')
  const original48 = await readEvidenceCsv('AWS_48.csv')
  assert.equal(b1Source.length, 8)
  assert.equal(original48.length, 48)
  const browser = await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(() => browser.close())
  const page = await browser.newPage({viewport:{width:1440,height:1000}, reducedMotion:'reduce'})
  page.setDefaultTimeout(5000)
  const { scenarios } = JSON.parse(await read('ui-scenarios.json'))
  await page.route('**/api/v1/auth/session', route => route.fulfill({ json:scenarios.find(item=>item.id==='session-active').response,
    headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'} }))
  await page.goto(origin + '/research')
  async function downloaded(label, evidenceName) {
    const pending = page.waitForEvent('download')
    await page.getByRole('button',{name:label,exact:true}).click()
    const download = await pending
    if (process.env.VCP_US21_ARTIFACTS) await download.saveAs(process.env.VCP_US21_ARTIFACTS + '/' + evidenceName + '.json')
    return JSON.parse(await readFile(await download.path(), 'utf8'))
  }
  async function capture(name) {
    if (process.env.VCP_US21_ARTIFACTS) await page.screenshot({path:process.env.VCP_US21_ARTIFACTS + '/' + name + '.png',fullPage:true})
  }
  function field(detail, label) { return detail.getByText(label,{exact:true}).locator('..').locator('dd').innerText() }
  const b1 = await downloaded('Export B1 results','b1-all')
  assert.equal(b1.confirmed,6)
  assert.equal(b1.rows.length,8)
  for (const ref of b1Source) {
    const [format, code] = ref.workload.split(' ')
    const size = code[0] === 'S' ? 'Small' : 'Large', arrival = code[1] === '1' ? 'Isolated' : 'Grouped'
    const row = b1.rows.find(r=>r.scenario===format && r.volume===size.toUpperCase() && r.arrival===arrival.toUpperCase())
    const c = row.configuration
    assert.deepEqual([c.sourceGroup,c.observationsPerMode,c.policyVersion,c.plannedSeriesUtc,c.fastestFixed,c.fixedMedianMs,c.balancedMedianMs,...c.balancedRangeMs,c.lambdaLowerMicroUsd,c.balancedUpperMicroUsd],
      [ref.workload,+ref.n_per_mode,+ref.policy,ref.series_UTC,ref.fastest_fixed,+ref.fixed_ms,+ref.balanced_ms,+ref.min_balanced_ms,+ref.max_balanced_ms,ref.lambda_lower_micro_USD || null,ref.balanced_upper_micro_USD || null])
    assert.equal(row.status,ref.status)
    assert.equal(row.timeRatio.toFixed(6),ref.time_ratio)
    assert.equal(row.costRatioUpper?.toFixed(6) ?? '',ref.cost_ratio)
    const trigger=page.getByRole('button',{name:'Review '+format+' '+size+' / '+arrival,exact:true})
    await trigger.click()
    const details=page.getByRole('region',{name:format+' · '+size+' / '+arrival,exact:true})
    assert.equal(await field(details,'Observations per mode'),ref.n_per_mode)
    assert.equal(await field(details,'Policy version'),'v'+ref.policy)
    assert.equal(await field(details,'Fastest fixed mode'),ref.fastest_fixed)
    assert.equal(await field(details,'Series (UTC)'),ref.series_UTC)
    await details.locator('summary').click()
    assert.equal(await field(details,'Balanced upper bound (µUSD)'),ref.balanced_upper_micro_USD || 'Not reported')
    if (ref.workload === 'CSV S3') await capture('01-b1-csv-s3')
    await trigger.click()
  }
  await page.getByRole('button',{name:'Review 2',exact:true}).click()
  const review = await downloaded('Export B1 results','b1-review')
  assert.deepEqual(review.rows.map(r=>[r.configuration.sourceGroup,r.status,r.costRatioUpper]),[['CSV S1','COST_UNCONFIRMED',null],['CSV L1','TIME_FAILED',null]])
  await page.getByRole('button',{name:'Review CSV Small / Isolated',exact:true}).click()
  await capture('02-review-uncertain')
  await page.getByRole('button',{name:'Historical model',exact:true}).click()
  let checked=0
  for (const format of ['CSV','IMAGE']) {
    await selectField(page,'Input format',format==='CSV'?'CSV':'Image')
    for (const [code, group] of [['S1','Small / Isolated'],['S3','Small / Grouped'],['L1','Large / Isolated'],['L3','Large / Grouped']]) {
      await selectField(page,'Workload',group)
      const exported = await downloaded('Export comparison','historical-'+format+'-'+code)
      assert.equal(exported.rows.length,6)
      const refs = original48.filter(ref=>ref.workload.toUpperCase()===format+' '+code)
      assert.equal(refs.length,6)
      for (const ref of refs) {
        const row=exported.rows.find(r=>r.mode===ref.mode)
        const c=row.configuration
        assert.equal(c.observationsPerMode,+ref.n_correct)
        assert.equal(c.policyVersion,format==='CSV'?3:6)
        assert.equal(c.seriesDate,format==='CSV'?'2026-12-15':'2026-12-21')
        assert.equal(row.medianEndToEndMs,+ref.median_ms)
        assert.ok(Math.abs(Number(row.meanModeledCostUsd) * 1e6 - Number(ref.mean_micro_USD_v2)) <= 0.00051)
        assert.ok(c.inputSize && c.scheduling && c.accountingScope)
        const label={WORKER_ONLY:'Worker only',LAMBDA_ONLY:'Lambda only',FARGATE_ONLY:'Fargate only',AUTO_BALANCED:'Auto balanced',AUTO_FASTEST:'Auto fastest',AUTO_CHEAPEST:'Auto cheapest'}[ref.mode]
        const button=page.getByRole('button',{name:'Review '+label+' evidence',exact:true})
        await button.click()
        const detail=page.getByRole('region',{name:label+' evidence',exact:true})
        assert.equal(await field(detail,'Policy version'),'v'+c.policyVersion)
        assert.equal(await field(detail,'Observations per mode'),ref.n_correct)
        assert.equal(await field(detail,'Input size'),c.inputSize)
        if (format==='CSV' && code==='S3' && ref.mode==='AUTO_BALANCED') await capture('03-historical-csv-s3')
        await button.click()
        checked++
      }
    }
  }
  assert.equal(checked,48)
})
