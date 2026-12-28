import { fixture, saved } from './fixtures.mjs'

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
  await heading(page,'Final B1 result').waitFor()
}
const historical = async context => {
  await research(context)
  const tab = button(context.page,'Historical model')
  if (await tab.isVisible()) await tab.click()
  await heading(context.page,'Historical cost model').scrollIntoViewIfNeeded()
}
const archive = async ({page,go,noArchive}) => {
  await go('/workflows/archive')
  await heading(page,'Archived workflows').waitFor()
  if (noArchive) await page.getByText('No archived workflows',{exact:true}).waitFor()
  else await page.getByText('Archived workflow',{exact:true}).waitFor()
}
const row = (n, name, setup, options = {}) => ({id:String(n).padStart(2,'0'), name, setup, ...options})

/**
 * Numbered state family map follows FVA backlog D/M01–33. A desktop/tablet capture
 * maps to D; a phone capture maps to M. The actual Figma export manifest can
 * override the exact published frame name via its image metadata.
 * Gaps must be explicit, not substituted with fabricated states.
 */
export const states = [
  row(1,'sign-in',async ({page,go})=>{await go('/login');await heading(page,'Welcome back').waitFor();await page.getByRole('link',{name:'Create an account'}).waitFor()},{guest:true}),
  row(2,'registration',async ({page,go})=>{await go('/register');await heading(page,'Create your account').waitFor()},{guest:true}),
  row(3,'email-verification',async ({page,go})=>{await go('/verify-email');await heading(page,'Verify your email').waitFor()},{guest:true, mappingNote:'Public verify page, not simulated verified mailbox.'}),
  row(4,'forgot-password',async ({page,go})=>{await go('/forgot-password');await heading(page,'Forgot your password?').waitFor()},{guest:true}),
  row(5,'reset-password',async ({page,go})=>{await go('/reset-password#token='+'A'.repeat(43));await heading(page,'Reset your password').waitFor()},{guest:true}),
  row(6,'workflow-library',library),
  row(7,'workflow-grid',async context=>{await library(context);await mode(context.page,'Grid')}),
  row(8,'workflow-search',async context=>{await library(context);await context.page.getByLabel('Search workflows').fill('Monthly');await button(context.page,'Open Monthly revenue').waitFor();await button(context.page,'Open '+workflow).waitFor({state:'hidden'})}),
  row(9,'workflow-actions',async context=>{await library(context);await menu(context.page)}),
  row(10,'new-workflow',async context=>{await library(context);await button(context.page,'New workflow').click();await context.page.getByRole('dialog',{name:'New workflow'}).waitFor()}),
  row(11,'pinned-library',async ({page,go})=>{await go('/workflows/pinned');await heading(page,'Pinned workflows').waitFor();await button(page,'Open '+workflow).waitFor()}),
  row(12,'collapsed-rail-or-mobile-list',async context=>{await library(context);if(context.page.viewportSize().width<690)await mode(context.page,'List');else{await button(context.page,'Collapse navigation').click();await button(context.page,'Expand navigation').waitFor()}},{mappingNote:'M12 uses list layout; desktop/ tablet use collapsed rail.'}),
  row(13,'profile',async context=>{await library(context);await button(context.page,'Profile').click();await selectMenu(context.page,'Profile');await context.page.getByRole('dialog',{name:'Profile'}).waitFor()}),
  row(14,'workflow-editor',editor),
  row(15,'editor-catalog',async context=>{await editor(context);await context.page.getByRole('button',{name:/^Add (first )?node$/}).click();await context.page.getByRole(context.page.viewportSize().width<690?'button':'menuitem',{name:'Add Validate block',exact:true}).waitFor()}),
  row(16,'editor-step-settings',async context=>{await editor(context);await context.page.getByRole('button',{name:/^(Configure Validate|Edit Validate, step 1)$/i}).click();await context.page.getByRole('dialog').waitFor()}),
  row(17,'launch-empty',launch),
  row(18,'launch-ready',ready),
  row(19,'launch-priority',async context=>{await ready(context);await context.page.getByRole('button',{name:/^Priority Balanced/}).click();await context.page.getByRole('menu').waitFor()}),
  row(20,'launch-step-inspect',async context=>{await launch(context);await context.page.getByRole('button',{name:/^Step 1:/}).click();await context.page.getByRole('dialog').waitFor()}),
  row(21,'run-progress',run,{run:'run-running', mappingNote:'Deterministic fixture snapshot and finite SSE stream; live connection indicator may differ. No live execution.'}),
  row(22,'run-completed',run),
  row(23,'output-preview',async context=>{await run(context);await context.page.getByRole('button',{name:/^Preview /}).first().click();await context.page.getByRole('dialog').getByRole('region',{name:'CSV preview table'}).waitFor()},{mappingNote:'Fixture CSV content only.'}),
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
  row(28,'research-workload',async context=>{await historical(context);await context.page.getByRole('combobox',{name:/^Workload/}).selectOption('LARGE / GROUPED')},{mappingNote:'Aggregate historical workload; individual trials unavailable.'}),
  row(29,'archived-library',archive),
  row(30,'archived-empty',archive,{noArchive:true}),
  row(31,'archive-confirmation',async context=>{await library(context);await menu(context.page);await selectMenu(context.page,'Archive');await button(context.page,'Archive workflow').waitFor()}),
  row(32,'archived-actions',async context=>{await archive(context);await menu(context.page,'Archived workflow');await context.page.getByRole('menuitem',{name:'Restore',exact:true}).waitFor()}),
  row(33,'restore-confirmation',async context=>{await archive(context);await menu(context.page,'Archived workflow');await selectMenu(context.page,'Restore');await button(context.page,'Restore workflow').waitFor()}),
]
