import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'

// Deliberately opt-in; this targets the actual local dev:mock HTTP server,
// never a browser-intercepted fixture, a deployment, or a staging account.
const rawURL = process.env.VCP_MOCK_PARITY_URL
const origin = rawURL ? new URL(rawURL).origin : null
if (origin && !['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname)) throw Error('A loopback mock-parity URL is required')
const button=(page,name)=>page.getByRole('button',{name,exact:true})
const heading=(page,name)=>page.getByRole('heading',{name,exact:true})
const section=(page,name)=>page.getByRole('navigation',{name:'Workflow library sections',exact:true}).getByRole('button',{name,exact:true})
const action=async (page,title,name)=>{await button(page,'Actions for '+title).click();await page.getByRole('menuitem',{name,exact:true}).click()}
const reply=(page,verb,path,predicate=()=>true)=>page.waitForResponse(r=>{
  const u=new URL(r.url());return u.origin===origin&&r.request().method()===verb&&u.pathname===path&&predicate(u)
})
const seed='CSV price processing'
const archived='Archived workflow'

async function open(t){
  const browser=await chromium.launch({executablePath:process.env.VCP_CHROMIUM_EXECUTABLE})
  t.after(()=>browser.close())
  const context=await browser.newContext({viewport:{width:1440,height:900},colorScheme:'dark',serviceWorkers:'block',acceptDownloads:true})
  const external=[],errors=[]
  // The only route guard aborts external URLs. Every local request runs
  // unmodified against the real Vite mock API; there are no fulfilled routes.
  await context.route('**/*',route=>{
    const u=new URL(route.request().url());if(u.origin!==origin){external.push(u.origin);return route.abort()}
    return route.continue()
  })
  const page=await context.newPage();page.setDefaultTimeout(12000)
  page.on('pageerror',e=>errors.push(String(e)))
  t.after(async()=>{assert.deepEqual(external,[],'No staging or other external browser requests');assert.deepEqual(errors,[],'No browser JS errors')})
  return page
}
async function signIn(page){
  await page.goto(origin+'/login')
  await heading(page,'Welcome back').waitFor()
  await page.getByRole('link',{name:'Sign up',exact:true}).waitFor()
  await page.getByRole('link',{name:'Forgot your password?',exact:true}).waitFor()
  await button(page,'Fill demo data').click()
  assert.equal(await page.getByLabel('Email',{exact:true}).inputValue(),'demo@example.test')
  assert.equal(await page.getByLabel('Password',{exact:true}).inputValue(),'demo-password')
  const pending=reply(page,'POST','/api/v1/auth/login')
  await button(page,'Sign in').click()
  assert.equal((await pending).status(),200)
  await button(page,'Open '+seed).waitFor()
  assert.ok(await page.locator('.sidebar').isVisible())
}

test('Mock-parity · connected library, real server sorting/pins/archive restore, profile and Research', {skip:!origin,timeout:120_000},async t=>{
  const page=await open(t);await signIn(page)
  for(const name of [seed,'Monthly revenue','Customer cleanup','Orders export']) await button(page,'Open '+name).waitFor()
  await button(page,'List view').click()
  const search=page.getByRole('searchbox',{name:'Search workflows',exact:true})
  await search.fill('Monthly')
  await button(page,'Open Monthly revenue').waitFor()
  await button(page,'Open '+seed).waitFor({state:'hidden'})
  const sorted=reply(page,'GET','/api/v1/workflows',u=>u.searchParams.get('q')==='Monthly'&&u.searchParams.get('sort')==='name_asc')
  await button(page,'Sort workflows').click()
  const menu=page.getByRole('menu')
  for(const name of ['Newest first','Oldest first','Name A–Z','Name Z–A','Fewest steps','Most steps']) await menu.getByRole('menuitemradio',{name,exact:true}).waitFor()
  await menu.getByRole('menuitemradio',{name:'Name A–Z',exact:true}).click()
  const response=await sorted;assert.equal(response.status(),200)
  assert.deepEqual((await response.json()).items.map(card=>card.name),['Monthly revenue'])
  await search.fill('')
  await button(page,'Open '+seed).waitFor()
  await page.setViewportSize({width:390,height:844})
  await page.locator('aside').getByRole('link',{name:'Pinned',exact:true}).click()
  await heading(page,'Pinned workflows').waitFor()
  await button(page,'Open '+seed).waitFor();await button(page,'Open Monthly revenue').waitFor()
  assert.equal(await button(page,'Open Customer cleanup').count(),0)
  await page.locator('aside').getByRole('link',{name:'My workflows',exact:true}).click()
  await section(page,'Archived').click();await heading(page,'Archived workflows').waitFor()
  await page.getByText(archived,{exact:true}).waitFor();await page.getByText('Archived price analysis',{exact:true}).waitFor()
  assert.equal(await button(page,'Open '+archived).count(),0)
  // Restore then rearchive the same synthetic record, so local test data is reusable.
  await action(page,archived,'Restore');await page.getByRole('dialog',{name:'Restore workflow',exact:true}).waitFor()
  await button(page,'Restore workflow').click();await page.getByText(archived,{exact:true}).waitFor({state:'hidden'})
  await section(page,'Active').click();await button(page,'Open '+archived).waitFor()
  await action(page,archived,'Archive');await page.getByRole('dialog',{name:'Archive workflow',exact:true}).waitFor()
  await button(page,'Archive workflow').click();await button(page,'Open '+archived).waitFor({state:'hidden'})
  await section(page,'Archived').click();await page.getByText(archived,{exact:true}).waitFor()
  // Profile must use a real mutable session, not a local-only UI placeholder.
  await button(page,'Profile').click();await page.getByRole('menuitem',{name:'Profile',exact:true}).click()
  const profile=page.getByRole('dialog',{name:'Profile',exact:true});await profile.waitFor()
  const field=profile.getByLabel('Display name',{exact:true});const previous=await field.inputValue()
  const next=previous==='Parity QA'?'Parity QA 2':'Parity QA'
  await field.fill(next);await profile.getByRole('button',{name:'Save changes',exact:true}).click();await profile.waitFor({state:'hidden'})
  await page.reload();await heading(page,'Archived workflows').waitFor()
  await button(page,'Profile').click();await page.getByRole('menuitem',{name:'Profile',exact:true}).click();await profile.waitFor()
  assert.equal(await field.inputValue(),next)
  if(previous)await field.fill(previous);else await profile.getByRole("button",{name:"Reset display name",exact:true}).click();await profile.getByRole('button',{name:'Save changes',exact:true}).click();await profile.waitFor({state:'hidden'})
  await page.locator('aside').getByRole('link',{name:'Research',exact:true}).click()
  await heading(page,'Research').waitFor()
  await page.getByRole('img',{name:'6 of 8 workloads confirmed',exact:true}).waitFor()
  const table=page.getByRole('table',{name:'Final full-cost B1 by workload',exact:true});await table.waitFor()
  const review=button(page,'Review CSV Small / Grouped');await review.click();assert.equal(await review.getAttribute('aria-expanded'),'true')
  const evidence=page.getByRole('region',{name:'CSV · Small / Grouped',exact:true})
  const disclosure=evidence.locator('details > summary')
  await disclosure.waitFor();await disclosure.click()
  assert.equal(await disclosure.locator('..').getAttribute('open'),'')
  await evidence.getByText('Evidence source',{exact:true}).waitFor()
  const published=JSON.parse(await readFile(new URL('../../fixtures/research-b1-full-cost.json',import.meta.url),'utf8'))
  const exact=published.rows.find(row=>row.scenario==='CSV'&&row.volume==='SMALL'&&row.arrival==='GROUPED')
  assert.ok(exact)
  assert.equal(await evidence.locator('.observed-evidence dd').getAttribute('title'),exact.source)
  assert.ok(await evidence.locator('.observed-evidence dd').isVisible())
  assert.equal(await evidence.getByText(String(exact.timeRatio),{exact:true}).count(),1)
  const tabs=page.getByRole('group',{name:'Research dataset',exact:true});await tabs.getByRole('button',{name:'Historical model',exact:true}).click()
  await page.getByRole('table',{name:'Historical comparison by execution mode',exact:true}).waitFor()
  await tabs.getByRole('button',{name:'B1 results',exact:true}).click();await table.waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true)
})

test('Mock-parity · real saved CSV editor, upload sample, forecast, execution, inline preview and exact download', {skip:!origin,timeout:120_000},async t=>{
  const page=await open(t);await signIn(page)
  await button(page,'Edit '+seed).click();await heading(page,seed).waitFor()
  await page.setViewportSize({width:390,height:844})
  const step=page.getByRole('button',{name:/^(Configure Filter|Edit Filter, step \d+)$/i});await step.waitFor();await step.click()
  const details=page.getByRole('dialog');await details.getByLabel('Column',{exact:true}).waitFor()
  await details.getByRole('button',{name:'Done',exact:true}).click();await details.waitFor({state:'hidden'})
  await page.goto(origin+'/workflows');await button(page,'Open '+seed).waitFor();await button(page,'Open '+seed).click()
  await heading(page,'Input file').waitFor();await button(page,'Use sample CSV').click()
  await page.getByText('Approximate whole-workflow estimate').waitFor()
  const launch=button(page,'Run workflow');await launch.click()
  await page.getByRole('status',{name:'Run status'}).getByText('Completed',{exact:true}).waitFor({timeout:60_000})
  const results=page.getByRole('region',{name:'Results',exact:true})
  const preview=results.getByRole('button',{name:/^Preview /});await preview.waitFor();await preview.click()
  const region=results.getByRole('region',{name:'CSV preview table',exact:true});await region.waitFor()
  // The seeded graph is the existing price/filter/transform/export workflow,
  // not a fabricated success fixture. Compare actual displayed cells and bytes.
  const expected=await readFile(new URL('../../fixtures/expected-output.csv',import.meta.url))
  const expectedRows=expected.toString('utf8').trim().split(/\r?\n/).map(line=>line.split(','))
  const table=await region.getByRole('row').evaluateAll(rows=>rows.map(row=>Array.from(row.querySelectorAll('th,td')).map(cell=>cell.textContent)))
  assert.deepEqual(table,expectedRows)
  assert.equal(await preview.getAttribute('aria-expanded'),'true')
  await preview.click();await region.waitFor({state:'hidden'})
  assert.equal(await preview.getAttribute('aria-expanded'),'false')
  assert.ok(await results.getByRole('button',{name:/^Download /}).isEnabled())
  const download=page.waitForEvent('download');await results.getByRole('button',{name:/^Download /}).click()
  const file=await download;assert.deepEqual(await readFile(await file.path()),expected)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true)
})

test('Mock-parity · registration, local mailbox verification and password recovery through connected forms', {skip:!origin,timeout:90_000},async t=>{
  const page=await open(t)
  const username='parity_'+Date.now().toString(36),email=username+'@example.invalid',password='Parity-only-password-123!',replacement='Parity-only-password-456!'
  await page.goto(origin+'/login');await page.getByRole('link',{name:'Sign up',exact:true}).click()
  await heading(page,'Create your account').waitFor()
  const fill=button(page,'Fill demo data')
  const fillBox=await fill.boundingBox(), labelBox=await page.locator('label[for="register-username"]').boundingBox()
  assert.ok(fillBox.height>=44 && fillBox.x>labelBox.x && Math.abs(fillBox.y+fillBox.height/2-labelBox.y-labelBox.height/2)<2)
  await fill.click()
  assert.match(await page.getByLabel('Username',{exact:true}).inputValue(),/^sample_[a-f0-9]{8}$/)
  assert.match(await page.getByLabel('Email',{exact:true}).inputValue(),/@example\.invalid$/)
  assert.equal(await page.getByLabel('Password',{exact:true}).inputValue(),await page.getByLabel('Confirm password',{exact:true}).inputValue())
  for(const [label,value] of [['Username',username],['Email',email],['Password',password],['Confirm password',password]])await page.getByLabel(label,{exact:true}).fill(value)
  const register=reply(page,'POST','/api/v1/auth/register');await button(page,'Create account').click();assert.equal((await register).status(),204)
  await heading(page,'Check your email').waitFor()
  const verifyMailbox=reply(page,'GET','/api/v1/mock/auth/mailbox',u=>u.searchParams.get('email')===email)
  await button(page,'Open local verification email').click();assert.equal((await verifyMailbox).status(),200)
  await heading(page,'Confirm your email').waitFor();assert.equal(new URL(page.url()).hash,'')
  const verify=reply(page,'POST','/api/v1/auth/email-verification/confirm');await button(page,'Confirm email').click();assert.equal((await verify).status(),204)
  await heading(page,'Email confirmed').waitFor()
  await page.goto(origin+'/login');await page.getByRole('link',{name:'Forgot your password?',exact:true}).click()
  await button(page,'Fill demo data').click();assert.equal(await page.getByLabel('Email',{exact:true}).inputValue(),'demo@example.test')
  await page.getByLabel('Email',{exact:true}).fill(email)
  const request=reply(page,'POST','/api/v1/auth/password-reset/request');await button(page,'Send reset link').click();assert.equal((await request).status(),204)
  await page.getByRole('status').getByText('If a local synthetic message exists, you can open it in this browser.',{exact:true}).waitFor()
  const resetMailbox=reply(page,'GET','/api/v1/mock/auth/mailbox',u=>u.searchParams.get('email')===email)
  await button(page,'Open local password reset email').click();assert.equal((await resetMailbox).status(),200)
  await heading(page,'Set a new password').waitFor();assert.equal(new URL(page.url()).hash,'')
  await page.getByLabel('New password',{exact:true}).fill(replacement);await page.getByLabel('Confirm password',{exact:true}).fill(replacement)
  const reset=reply(page,'POST','/api/v1/auth/password-reset/confirm');await button(page,'Save password').click();assert.equal((await reset).status(),204)
  await heading(page,'Password changed').waitFor()
  await page.goto(origin+'/login');await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(replacement)
  const login=reply(page,'POST','/api/v1/auth/login');await button(page,'Sign in').click();assert.equal((await login).status(),200)
  await button(page,'New workflow').waitFor();assert.equal(await button(page,'Open '+seed).count(),0,'New account must not inherit demo workflows')
})
