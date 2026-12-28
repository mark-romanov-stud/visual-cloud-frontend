import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, realpath } from 'node:fs/promises'
import path from 'node:path'

export const fixtureInputs = [
  'fixtures/ui-scenarios.json','fixtures/input-valid.csv','fixtures/expected-output.csv',
  'fixtures/research-b1-full-cost.json','fixtures/research-observed.json','tests/visual/fixtures.mjs',
]
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const hex64 = /^[a-f0-9]{64}$/

function git(root,args,encoding){
  return execFileSync('git',args,{cwd:root,encoding,maxBuffer:32*1024*1024})
}
export function fixtureHashAtRevision(root, revision) {
  return sha(Buffer.concat(fixtureInputs.map(file=>git(root,['show',revision+':'+file]))))
}

/** A reused capture is immutable evidence, not a recapture of current code.
 * Require a clean committed source, verify Git tree and fixture bytes at that
 * exact SHA, preserve the original report digest and reject corrupt PNGs. */
export async function readCaptureReport(directory, root) {
  const resolved=await realpath(directory)
  const bytes=await readFile(path.join(resolved,'report.json'))
  const report=JSON.parse(bytes.toString('utf8'))
  if(report.mode!=='capture'||report.dirtySource!==false||!/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(report.revision)||!Array.isArray(report.results))throw Error('A clean committed capture report is required')
  if(!hex64.test(report.environment?.fixtureHash??''))throw Error('Capture fixture hash is missing')
  const sourceTree=git(root,['rev-parse',report.revision+'^{tree}'],'utf8').trim()
  if(report.sourceTree&&report.sourceTree!==sourceTree)throw Error('Capture source tree does not match Git revision')
  if(fixtureHashAtRevision(root,report.revision)!==report.environment.fixtureHash)throw Error('Capture fixture hash does not match committed source')
  return {directory:resolved,report,provenance:{revision:report.revision,sourceTree,dirtySource:false,
    sourceTreeEvidence:report.sourceTree?'capture-verified-against-git':'derived-from-exact-git-revision',
    fixtureHash:report.environment.fixtureHash,manifestSha256:sha(bytes),environment:report.environment}}
}

export async function readCapturedScreenshot(capture,key,viewport,theme,mapping) {
  const candidates=capture.report.results.filter(entry=>entry.key===key)
  if(candidates.length!==1)throw Error('Missing or ambiguous captured state '+key)
  const entry=candidates[0]
  if(entry.status!=='captured'||!entry.actual||!hex64.test(entry.actualSha256??''))throw Error('No successful hashed capture for '+key)
  if(entry.theme!==theme||entry.viewport?.width!==viewport.width||entry.viewport?.height!==viewport.height)throw Error('Captured viewport or theme differs for '+key)
  if(mapping&&(entry.state!==mapping.name||entry.mappingIdentity!==mapping.mappingIdentity))throw Error('Captured semantic state mapping does not match the current verified frame mapping for '+key+'; recapture this state')
  const file=await realpath(path.resolve(capture.directory,entry.actual))
  if(!file.startsWith(capture.directory+path.sep))throw Error('Captured screenshot escapes its artifact directory')
  const bytes=await readFile(file)
  if(sha(bytes)!==entry.actualSha256)throw Error('Captured screenshot hash mismatch for '+key)
  return {bytes,entry}
}
