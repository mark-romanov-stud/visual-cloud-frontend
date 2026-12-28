import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
import { fixtureHashAtRevision, readCaptureReport, readCapturedScreenshot } from './capture-report.mjs'

test('capture reuse verifies source commit, fixture and actual screenshot hashes, clean status and path scope',async t=>{
  const root=fileURLToPath(new URL('../..',import.meta.url))
  const revision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()
  const directory=await mkdtemp(path.join(os.tmpdir(),'vcp-visual-capture-report-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const viewport={width:1440,height:900}, theme='dark',key='desktop-dark-01'
  const bytes=Buffer.from('test screenshot bytes')
  const sha=createHash('sha256').update(bytes).digest('hex')
  const mapping={name:'sign-in',mappingIdentity:'verified:D01:v1'}
  const entry={key,viewport,theme,state:mapping.name,mappingIdentity:mapping.mappingIdentity,actual:'capture.png',actualSha256:sha,status:'captured'}
  const report={mode:'capture',revision,dirtySource:false,environment:{fixtureHash:fixtureHashAtRevision(root,revision)},results:[entry]}
  await writeFile(path.join(directory,'capture.png'),bytes)
  const save=()=>writeFile(path.join(directory,'report.json'),JSON.stringify(report))
  await save()
  const capture=await readCaptureReport(directory,root)
  assert.equal(capture.provenance.manifestSha256.length,64)
  assert.deepEqual((await readCapturedScreenshot(capture,key,viewport,theme,mapping)).bytes,bytes)
  await assert.rejects(readCapturedScreenshot(capture,key,viewport,theme,{...mapping,name:'wrong-state'}),/semantic state mapping/)
  await assert.rejects(readCapturedScreenshot(capture,key,viewport,theme,{...mapping,mappingIdentity:'verified:D01:v2'}),/semantic state mapping/)
  await assert.rejects(readCapturedScreenshot(capture,'desktop-dark-02',viewport,theme),/Missing or ambiguous/)
  await writeFile(path.join(directory,'capture.png'),Buffer.from('changed'))
  await assert.rejects(readCapturedScreenshot(capture,key,viewport,theme),/hash mismatch/)
  entry.actual='../outside.png';await save()
  // An existing outside file must not be readable; absent outside file also fails.
  await assert.rejects(readCapturedScreenshot(await readCaptureReport(directory,root),key,viewport,theme))
  report.dirtySource=true; await save()
  await assert.rejects(readCaptureReport(directory,root),/clean committed/)
  report.dirtySource=false; report.environment.fixtureHash='0'.repeat(64); await save()
  await assert.rejects(readCaptureReport(directory,root),/fixture hash does not match/)
})
