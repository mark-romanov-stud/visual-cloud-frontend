import assert from 'node:assert/strict'
import { fixture, saved, designEditor, visualRegistration } from './fixtures.mjs'

const button = (page, name) => page.getByRole('button', {name, exact:true})
const heading = (page, name) => page.getByRole('heading', {name, exact:true})
const workflow = saved.workflow.name
const path = '/workflows/' + saved.workflow.id
const launchPath = path + '/versions/' + saved.version.id + '/launch'
const library = async ({page, go}) => {
  await go('/workflows')
  await button(page, 'Open '+workflow).waitFor()
}
const mode = async (page, name) => {
  const control = button(page, name+' view')
  if (await control.getAttribute('aria-pressed') !== 'true') await control.click()
  if (name === 'Grid') await page.getByRole('article',{name:workflow,exact:true}).waitFor()
  else await page.getByRole('rowheader').getByRole('button',{name:'Edit '+workflow,exact:true}).waitFor()
}
const menu = async (page, title = workflow) => {
  await button(page,'Actions for '+title).click()
  await page.getByRole('menu').waitFor()
}
const selectMenu = async (page,name) => page.getByRole('menuitem',{name,exact:true}).click()
const editor = async ({page,go}) => {
  await go(path+'/edit')
  await heading(page,designEditor.workflow.name).waitFor()
  const step = page.getByRole('button',{name:/^(Configure Check columns|Edit Check columns, step 1)$/i})
  await step.waitFor()
}
const launch = async ({page,go,activeSaved=saved}) => {
  await go(launchPath)
  await heading(page,'Input file').waitFor()
  await heading(page,activeSaved.workflow.name).waitFor()
}
const ready = async context => {
  await launch(context)
  await context.page.getByRole('region',{name:'Input file'}).locator('input[type=file]').setInputFiles({
    name:'input-valid.csv',mimeType:'text/csv',buffer:context.uploadCsv,
  })
  await context.page.getByText('Approximate whole-workflow estimate').waitFor()
}
const run = async ({page,go,snapshot}) => {
  await go('/runs/'+snapshot.run.id)
  await page.getByRole('status',{name:'Run status'}).getByText(snapshot.run.status === 'RUNNING' ? 'Running' : 'Completed',{exact:true}).waitFor()
}
const research = async ({page,go}) => {
  await go('/research')
  await heading(page,'Research').waitFor()
  await page.getByRole('table',{name:'Final full-cost B1 by workload',exact:true}).waitFor()
  await page.getByRole('img',{name:'6 of 8 workloads confirmed',exact:true}).waitFor()
  const b1Tab=page.getByRole('group',{name:'Research dataset',exact:true}).getByRole('button',{name:'B1 results',exact:true})
  assert.equal(await b1Tab.getAttribute('aria-pressed'),'true')
}
const historical = async context => {
  await research(context)
  const {page}=context
  const tab=page.getByRole('group',{name:'Research dataset',exact:true}).getByRole('button',{name:'Historical model',exact:true})
  await tab.click()
  assert.equal(await tab.getAttribute('aria-pressed'),'true')
  await page.getByRole('table',{name:'Historical comparison by execution mode',exact:true}).waitFor()
}
const archive = async ({page,go,noArchive}) => {
  await go('/workflows/archive')
  await heading(page,'Archived workflows').waitFor()
  const archivedTab=page.getByRole('navigation',{name:'Workflow library sections',exact:true}).getByRole('button',{name:'Archived',exact:true})
  assert.equal(await archivedTab.getAttribute('aria-current'),'page')
  if (noArchive) await page.getByText('No archived workflows',{exact:true}).waitFor()
  else await page.getByText('Archived workflow',{exact:true}).waitFor()
}
// Bump the mapping revision whenever the semantic state behind an ID changes.
const row = (n, name, setup, options = {}) => {
  const id=String(n).padStart(2,'0')
  return {id,name,setup,mappingIdentity:`andrey-live-2026-12-28:${id}:${name}:v1`,...options}
}

/**
 * Numbered state family map follows Andrey's verified live Figma D/M01–33
 * screen names. Desktop maps to D, phone to M, tablet to T only where an
 * explicit tablet frame exists; otherwise tablet remains an adaptation.
 * Gaps must be explicit, not substituted with fabricated states.
 */
export const states = [
  row(1,'sign-in',async ({page,go})=>{
    await go('/login')
    await heading(page,'Welcome back').waitFor()
    await page.getByRole('link',{name:'Sign up',exact:true}).waitFor()
    await page.getByRole('link',{name:'Forgot your password?',exact:true}).waitFor()
  },{guest:true}),
  row(2,'registration',async ({page,go})=>{
    await go('/register')
    await heading(page,'Create your account').waitFor()
    await page.getByLabel('Username',{exact:true}).waitFor()
    await button(page,'Create account').waitFor()
  },{guest:true}),
  row(3,'email-verification',async ({page,go})=>{
    await go('/register')
    await heading(page,'Create your account').waitFor()
    await page.getByLabel('Username',{exact:true}).fill(visualRegistration.username)
    await page.getByLabel('Email',{exact:true}).fill(visualRegistration.email)
    await page.getByLabel('Password',{exact:true}).fill(visualRegistration.password)
    await page.getByLabel('Confirm password',{exact:true}).fill(visualRegistration.password)
    await button(page,'Create account').click()
    await heading(page,'Check your email').waitFor()
    await page.getByRole('status').getByText('If this address is awaiting verification, an email will be sent.',{exact:true}).waitFor()
    assert.equal(await page.getByLabel('Email',{exact:true}).inputValue(),visualRegistration.email)
  },{guest:true,mappingIdentity:'andrey-live-2026-12-28:03:email-verification:v2',mappingNote:'Post-registration verification request using fixture-only HTTP 204; no account or email was created on a real backend.'}),
  row(4,'forgot-password',async ({page,go})=>{
    await go('/forgot-password')
    await heading(page,'Reset your password').waitFor()
    await button(page,'Send reset link').waitFor()
  },{guest:true}),
  row(5,'reset-password',async ({page,go})=>{
    await go('/reset-password#token='+'A'.repeat(43))
    await heading(page,'Set a new password').waitFor()
    await page.getByLabel('New password',{exact:true}).waitFor()
    await page.getByLabel('Confirm password',{exact:true}).waitFor()
    assert.equal(new URL(page.url()).hash,'')
  },{guest:true}),
  row(6,'workflow-library',async context=>{
    await library(context)
    const {page}=context
    const activeTab=page.getByRole('navigation',{name:'Workflow library sections',exact:true}).getByRole('button',{name:'Active',exact:true})
    assert.equal(await activeTab.getAttribute('aria-current'),'page')
    assert.equal(await button(page,'Grid view').getAttribute('aria-pressed'),'true')
  },{mappingIdentity:'andrey-live-2026-12-28:06:workflow-library:v2',mappingNote:'User-approved fresh Grid default across devices; M06 originally depicted List. State 07 explicitly selects List for matching list/search reference.'}),
  row(7,'workflow-list-search',async context=>{
    await library(context);await mode(context.page,'List')
    await context.page.getByLabel('Search workflows').fill('Monthly')
    await button(context.page,'Open Monthly revenue').waitFor()
    await button(context.page,'Open '+workflow).waitFor({state:'hidden'})
  }),
  row(8,'workflow-sort-menu',async context=>{
    await library(context)
    const {page}=context
    await button(page,'Sort workflows').click()
    const menu=page.getByRole('menu')
    const expected=['Newest first','Oldest first','Name A–Z','Name Z–A','Fewest steps','Most steps']
    for(const name of expected)await menu.getByRole('menuitemradio',{name,exact:true}).waitFor()
    assert.equal(await menu.getByRole('menuitemradio').count(),6)
    assert.equal(await menu.getByRole('menuitemradio',{name:'Newest first',exact:true}).getAttribute('aria-checked'),'true')
  },{mappingNote:'Capture the real open six-option sort radio menu.'}),
  row(9,'workflow-actions',async context=>{await library(context);await menu(context.page)}),
  row(10,'new-workflow',async context=>{await library(context);await button(context.page,'New workflow').click();await context.page.getByRole('dialog',{name:'New workflow'}).waitFor()}),
  row(11,'pinned-library',async ({page,go})=>{await go('/workflows/pinned');await heading(page,'Pinned workflows').waitFor();await button(page,'Open '+workflow).waitFor()}),
  row(12,'collapsed-pins-or-mobile-grid',async context=>{
    await library(context)
    const {page}=context
    if(page.viewportSize().width<690){
      await mode(page,'Grid')
    }else{
      await button(page,'Collapse navigation').click()
      await button(page,'Expand navigation').waitFor()
      const pins=page.getByRole('navigation',{name:'Workspace'}).getByRole('button',{name:'Pinned',exact:true})
      await pins.click()
      await page.getByRole('link',{name:'Open pinned library',exact:true}).waitFor()
      await page.getByRole('list',{name:'Pinned workflows'}).getByRole('link',{name:workflow,exact:true}).waitFor()
      if(await pins.getAttribute('aria-expanded')!=='true')throw Error('Collapsed pinned popup is not open')
    }
  },{mappingNote:'D12 collapsed rail with pins popup; M12 grid view. Tablet uses adaptive collapsed popup.'}),
  row(13,'profile',async context=>{
    await library(context);await button(context.page,'Profile').click();await selectMenu(context.page,'Profile')
    const panel=context.page.getByRole('dialog',{name:'Profile'});await panel.waitFor()
    const theme=await context.page.locator('html').getAttribute('data-theme')
    const radio=panel.getByRole('group',{name:'Appearance',exact:true}).getByRole('radio',{name:theme==='dark'?'Dark':'Light',exact:true})
    await radio.check()
    assert.equal(await radio.isChecked(),true)
    assert.equal(await panel.getByRole('button',{name:'Save changes',exact:true}).isEnabled(),true)
  },{mappingIdentity:'andrey-live-2026-12-28:13:profile:v2',mappingNote:'Native selected appearance shown as an actual pending local preference, not a profile mutation.'}),
  row(14,'workflow-editor',editor,{editorDesign:true,mappingIdentity:'andrey-live-2026-12-28:14:workflow-editor:v2',mappingNote:'Synthetic five-step typed CSV design graph; operations use supported contracts, no staging data.'}),
  row(15,'editor-catalog',async context=>{
    await editor(context)
    const {page}=context,viewport=page.viewportSize()
    if(viewport.width<690)await page.getByRole('button',{name:/^Add (first )?node$/}).click()
    else await page.locator('.react-flow__pane').click({button:'right',position:{x:Math.round(viewport.width/3),y:Math.round(viewport.height*492/900)}})
    await page.getByRole(viewport.width<690?'button':'menuitem',{name:'Add Validate block',exact:true}).waitFor()
    if(viewport.width>=690)await page.getByText('Add node · CSV',{exact:true}).waitFor()
  },{editorDesign:true,mappingIdentity:'andrey-live-2026-12-28:15:editor-catalog:v3',mappingNote:'Desktop D15 opens actual canvas context menu at native proportional anchor; mobile uses Add node bottom sheet.'}),
  row(16,'editor-filter-settings',async context=>{
    await editor(context)
    await context.page.getByRole('button',{name:/^(Configure Greater than 500|Edit Greater than 500, step 3)$/i}).click()
    const panel=context.page.getByRole('dialog')
    await panel.getByLabel('Column',{exact:true}).waitFor()
    assert.equal(await panel.getByLabel('Column',{exact:true}).inputValue(),'total_eur')
    assert.equal(await panel.getByRole('combobox',{name:'Operator',exact:true}).textContent(),'>')
    assert.equal(await panel.getByLabel('Value',{exact:true}).inputValue(),'500')
    // The drawer can trigger a React Flow viewport settle after its portal opens.
    // Wait for that transient geometry before the independent pixel-stability check.
    await context.page.waitForTimeout(500)
  },{editorDesign:true,mappingIdentity:'andrey-live-2026-12-28:16:editor-filter-settings:v2',mappingNote:'Exact third Filter in synthetic typed five-step CSV design graph.'}),
  row(17,'launch-empty',launch,{editorDesign:true,mappingIdentity:'andrey-live-2026-12-28:17:launch-empty:v2',mappingNote:'Synthetic typed native five-step graph; upload not selected.'}),
  row(18,'launch-ready',ready,{editorDesign:true,mappingIdentity:'andrey-live-2026-12-28:18:launch-ready:v2',mappingNote:'Synthetic typed native five-step graph; fixture upload/forecast IDs, no real execution.'}),
  row(19,'launch-priority',async context=>{await ready(context);await context.page.getByRole('button',{name:/^Priority Balanced/}).click();await context.page.getByRole('menu').waitFor()},{editorDesign:true,mappingIdentity:'andrey-live-2026-12-28:19:launch-priority:v2',mappingNote:'Synthetic typed native five-step graph; recommendation comes only from the actual fixture forecast and may differ from design.'}),
  row(20,'launch-step-inspect',async context=>{await ready(context);await context.page.getByRole('button',{name:/^Step 3:/}).click();await context.page.getByRole('dialog').waitFor()},{editorDesign:true,mappingIdentity:'andrey-live-2026-12-28:20:launch-step-inspect:v2',mappingNote:'Synthetic five-step typed CSV design graph; inspection of the third Filter; forecast and upload use local fixture IDs, no execution.'}),
  row(21,'run-progress',async context=>{await run(context);await context.page.getByRole('button',{name:'Cancel run'}).waitFor()},{run:'run-running',healthyRun:true,mappingIdentity:'andrey-live-2026-12-28:21:run-progress:healthy-capability-v2',mappingNote:'Existing RUNNING response, visual-only supported can_cancel capability variant and held-open test EventSource, no real execution or cancellation. Disconnection remains covered by behavior tests.'}),
  row(22,'run-completed',run,{run:'run-metrics-late',mappingIdentity:'andrey-live-2026-12-28:22:run-completed:published-measurements-v2',mappingNote:'Published completed metrics fixture; not live measurements.'}),
  row(23,'output-preview',async context=>{await run(context);await context.page.getByRole('button',{name:/^Preview /}).first().click();await context.page.locator('.run-file-shell .file-preview-inline').getByRole('region',{name:'CSV preview table'}).waitFor()},{run:'run-metrics-late',mappingIdentity:'andrey-live-2026-12-28:23:output-preview:published-measurements-v2',mappingNote:'Published completed metrics fixture and existing local CSV bytes only.'}),
  row(24,'run-step-details',async context=>{
    await run(context)
    const {node_id:id}=context.snapshot.nodes[0]
    await context.page.locator(`[data-mobile-run-node="${id}"]:visible,[data-run-node="${id}"]:visible`).first().click()
    await context.page.getByRole('region',{name:'Inspect block'}).waitFor()
    await context.page.locator('[data-detail-source="live"]').waitFor({state:'attached'})
  },{run:'run-metrics-late',completedStepView:true,mappingIdentity:'D/M24 completed Validate; published run-metrics-late snapshot with synthetic coherent attempt/output fixture',mappingNote:'Test-only synthetic completed Validate detail; saved parameters, graph revision and source-attempt/output identity are consistent; not production observations.'}),
  row(25,'run-details',async context=>{await run(context);await context.page.getByText('Run details',{exact:true}).click();await context.page.locator('details[open]').waitFor()},{run:'run-metrics-late',mappingIdentity:'andrey-live-2026-12-28:25:run-details:published-measurements-v2',mappingNote:'Published completed metrics fixture; not live measurements.'}),
  row(26,'research-b1',research),
  row(27,'research-historical',historical),
  row(28,'research-workload-details',async context=>{
    await research(context)
    const {page}=context
    const review=page.getByRole('button',{name:'Review CSV Small / Grouped',exact:true})
    await review.click()
    assert.equal(await review.getAttribute('aria-expanded'),'true')
    const details=page.getByRole('region',{name:'CSV · Small / Grouped',exact:true})
    await details.getByText('Evidence · Small CSV spaced live series',{exact:true}).waitFor()
    await details.getByText(/Both ratios met the 1.20× limit/).waitFor()
    // Native M28 is M26 scrolled by 176 CSS px (pixel-matched heading).
    if(page.viewportSize().width<690)await page.evaluate(()=>window.scrollTo({top:176,behavior:'instant'}))
    else await details.scrollIntoViewIfNeeded()
  },{mappingNote:'Verified native Figma M28: B1 CSV Small / Grouped workload detail expanded inline; phone scroll offset 176 CSS px, measured against M26 heading pixels; actual evidence.'}),
  row(29,'archived-library',async context=>{await archive(context);assert.equal(await button(context.page,'Grid view').getAttribute('aria-pressed'),'true')},
    {mappingIdentity:'andrey-live-2026-12-28:29:archived-library:v2',mappingNote:'User-approved fresh Grid default in Active and Archived; M29 originally depicted List. Do not equate this deliberate preference difference with pixel parity.'}),
  row(30,'archived-actions',async context=>{await archive(context);await menu(context.page,'Archived workflow');await context.page.getByRole('menuitem',{name:'Restore',exact:true}).waitFor()}),
  row(31,'archive-confirmation',async context=>{await library(context);await menu(context.page);await selectMenu(context.page,'Archive');await button(context.page,'Archive workflow').waitFor()}),
  row(32,'restore-confirmation',async context=>{await archive(context);await menu(context.page,'Archived workflow');await selectMenu(context.page,'Restore');await button(context.page,'Restore workflow').waitFor()}),
  row(33,'archived-empty',archive,{noArchive:true}),
]
