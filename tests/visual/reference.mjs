import { createHash } from 'node:crypto'

const digest = value => createHash('sha256').update(value).digest('hex')
const logicalPattern = /^(D|M|T)\d{2}$/
const themes = ['dark','light']
const devices = {D:'desktop',M:'phone',T:'tablet'}

/** Accept the actual native, read-only FVA-00 exporter manifest directly.
 * A normalized manifest remains useful for manually exported exact frames.
 * Missing native hash is not called verified: the runner computes it locally. */
export function parseReferenceManifest(bytes) {
  const data = JSON.parse(bytes.toString('utf8'))
  const manifestSha256 = digest(bytes)
  if(Array.isArray(data.exports)) {
    if(data.schemaVersion!==1||!data.requestedFileKey||!data.page?.id||!data.page?.name||!data.createdAt)throw Error('Incomplete native Figma export provenance')
    if(data.verifiedFileKey&&data.verifiedFileKey!==data.requestedFileKey)throw Error('Native exporter file key mismatch')
    const frames=data.exports.filter(item=>item.logicalId&&logicalPattern.test(item.logicalId)).map(item=>{
      const theme=String(item.theme).toLowerCase()
      const device=String(item.device).toLowerCase()
      if(!themes.includes(theme)||devices[item.logicalId[0]]!==device||!item.frameId||!item.name||!item.filename||!Number.isInteger(item.pngWidth)||!Number.isInteger(item.pngHeight))throw Error('Invalid numbered native frame '+item.logicalId)
      if(item.themeEvidence?.conflict)throw Error('Conflicting native theme evidence for '+item.logicalId)
      return {id:item.logicalId,theme,device,file:item.filename,nodeId:item.frameId,name:item.name,link:item.link,sha256:item.sha256??null,width:item.pngWidth,height:item.pngHeight,sectionName:item.sectionName}
    })
    return {frames,provenance:{type:'native-fva00',requestedFileKey:data.requestedFileKey,verifiedFileKey:data.verifiedFileKey??null,page:data.page,createdAt:data.createdAt,manifestSha256,exportedCount:data.exportedCount??data.exports.length}}
  }
  if(!data.source||!data.revision||!Array.isArray(data.frames))throw Error('Reference manifest must include source, revision and frames[]')
  const frames=data.frames.map(item=>{
    if(!logicalPattern.test(item.id)||!themes.includes(item.theme)||!item.file||!item.nodeId||!item.name||!item.sha256)throw Error('Invalid reference frame '+item.id)
    return {...item,device:devices[item.id[0]]}
  })
  return {frames,provenance:{type:'normalized-reference',source:data.source,revision:data.revision,manifestSha256}}
}
export function lookupReference(reference,id,theme){
  const frames=reference.frames.filter(item=>item.id===id&&item.theme===theme)
  if(frames.length>1)throw Error('Ambiguous duplicate Figma references '+id+' '+theme)
  return frames[0]??null
}
