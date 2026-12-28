import assert from 'node:assert/strict'
import { fixture, saved, visualRegistration } from './fixtures.mjs'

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
  await heading(page,workflow).waitFor()
  const step = page.getByRole('button',{name:/^(Configure Validate|Edit Validate, step 1)$/i})
  await step.waitFor()
}
const launch = async ({page,go}) => {
  await go(launchPath)
  await heading(page,'Input file').waitFor()
  await heading(page,workflow).waitFor()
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
  await page.getByRole('status',{name:'Run status'}).getByText(snapshot.run.status === 'RUNNING' ? 'Running' : 'Succeeded',{exact:true}).waitFor()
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
    const view=page.viewportSize().width<690?'List':'Grid'
    assert.equal(await button(page,view+' view').getAttribute('aria-pressed'),'true')
  }),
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
  row(13,'profile',async context=>{await library(context);await button(context.page,'Profile').click();await selectMenu(context.page,'Profile');await context.page.getByRole('dialog',{name:'Profile'}).waitFor()}),
  row(14,'workflow-editor',editor),
  row(15,'editor-catalog',async context=>{await editor(context);await context.page.getByRole('button',{name:/^Add (first )?node$/}).click();await context.page.getByRole(context.page.viewportSize().width<690?'button':'menuitem',{name:'Add Validate block',exact:true}).waitFor()}),
  row(16,'editor-filter-settings',async context=>{
    await editor(context)
    await context.page.getByRole('button',{name:/^(Configure Filter|Edit Filter, step 2)$/i}).click()
    await context.page.getByRole('dialog').getByLabel('Column',{exact:true}).waitFor()
    // The drawer can trigger a React Flow viewport settle after its portal opens.
    // Wait for that transient geometry before the independent pixel-stability check.
    await context.page.waitForTimeout(500)
  }),
  row(17,'launch-empty',launch),
  row(18,'launch-ready',ready),
  row(19,'launch-priority',async context=>{await ready(context);await context.page.getByRole('button',{name:/^Priority Balanced/}).click();await context.page.getByRole('menu').waitFor()}),
  row(20,'launch-step-inspect',async context=>{await launch(context);await context.page.getByRole('button',{name:/^Step 1:/}).click();await context.page.getByRole('dialog').waitFor()}),
  row(21,'run-progress',run,{run:'run-running', mappingNote:'Deterministic fixture snapshot and finite SSE stream; live connection indicator may differ. No live execution.'}),
  row(22,'run-completed',run),
  row(23,'output-preview',async context=>{await run(context);await context.page.getByRole('button',{name:/^Preview /}).first().click();await context.page.locator('.run-file-shell .file-preview-inline').getByRole('region',{name:'CSV preview table'}).waitFor()},{mappingNote:'Fixture CSV content only.'}),
  row(24,'run-step-details',async context=>{
    await run(context)
    const {node_id:id}=fixture('node-selection-fallback')
    await context.page.locator(`[data-mobile-run-node="${id}"]:visible,[data-run-node="${id}"]:visible`).first().click()
    await heading(context.page,'Inspect block').waitFor()
    await context.page.locator('[data-detail-source="live"]').waitFor()
  },{run:'run-running',mappingNote:'Uses the genuine node-details fixture paired with its running snapshot.'}),
  row(25,'run-details',async context=>{await run(context);await context.page.getByText('Run details',{exact:true}).click();await context.page.locator('details[open]').waitFor()}),
  row(26,'research-b1',research),
  row(27,'research-historical',historical),
  row(28,'research-workload-details',async context=>{
    await research(context)
    const {page}=context
    const review=page.getByRole('button',{name:'Review CSV Small / Grouped',exact:true})
    await review.click()
    assert.equal(await review.getAttribute('aria-expanded'),'true')
    const details=page.getByRole('region',{name:'CSV · Small / Grouped',exact:true})
    await details.getByText('Evidence source',{exact:true}).waitFor()
    await details.getByText('Both measured ratios are at or below the required threshold.',{exact:true}).waitFor()
    if(page.viewportSize().width<690)await heading(page,'Auto balanced vs. fixed modes').evaluate(element=>element.scrollIntoView({block:'start'}))
    else await details.scrollIntoViewIfNeeded()
  },{mappingNote:'Verified Figma M28: B1 CSV Small / Grouped workload detail expanded inline, scrolled to comparison heading on phone, with actual evidence.'}),
  row(29,'archived-library',archive),
  row(30,'archived-actions',async context=>{await archive(context);await menu(context.page,'Archived workflow');await context.page.getByRole('menuitem',{name:'Restore',exact:true}).waitFor()}),
  row(31,'archive-confirmation',async context=>{await library(context);await menu(context.page);await selectMenu(context.page,'Archive');await button(context.page,'Archive workflow').waitFor()}),
  row(32,'restore-confirmation',async context=>{await archive(context);await menu(context.page,'Archived workflow');await selectMenu(context.page,'Restore');await button(context.page,'Restore workflow').waitFor()}),
  row(33,'archived-empty',archive,{noArchive:true}),
]
