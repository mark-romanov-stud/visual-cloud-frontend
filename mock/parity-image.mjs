import { randomUUID } from 'node:crypto'
import { accessSync, constants } from 'node:fs'
import { createRequire } from 'node:module'
import { now } from './workflows.mjs'

const require = createRequire(import.meta.url)
export const imageMockByteLimit = 10 * 1024 * 1024
export const imageMockPixelLimit = 20_000_000
const pngSignature = Buffer.from([137,80,78,71,13,10,26,10])
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
export class ImageMockError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}
const invalid = () => new ImageMockError(422,'IMAGE_INVALID','Choose a valid static PNG or JPEG image.')
const unsupported = () => new ImageMockError(415,'UNSUPPORTED_FILE_TYPE','Choose a static PNG or JPEG image.')
const animated = () => new ImageMockError(422,'IMAGE_ANIMATION_UNSUPPORTED','Animated images are not supported.')
const pixelLimit = () => new ImageMockError(422,'IMAGE_PIXEL_LIMIT_EXCEEDED','The decoded image exceeds the maximum pixel limit.')
const byteLimit = () => new ImageMockError(413,'UPLOAD_TOO_LARGE','Choose an image up to 10 MiB.')
const unavailable = () => new ImageMockError(503,'IMAGE_MOCK_UNAVAILABLE','Local IMAGE processing requires an available Chromium browser.')

function chromiumExecutable() {
  try {
    const { chromium } = require('playwright')
    const candidates = process.env.VCP_CHROMIUM_EXECUTABLE
      ? [process.env.VCP_CHROMIUM_EXECUTABLE]
      : [chromium.executablePath(), ...(process.platform === 'darwin' ? [macChrome] : [])]
    for (const executablePath of candidates) {
      try { accessSync(executablePath, constants.X_OK); return { chromium, executablePath } } catch { /* try next */ }
    }
  } catch { /* local optional image processing unavailable */ }
  return null
}
export const imageMockAvailable = () => chromiumExecutable() !== null

const crcTable = Uint32Array.from({length:256},(_,value) => {
  for(let bit=0;bit<8;bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0)
  return value >>> 0
})
function crc32(bytes) {
  let crc = 0xffffffff
  for(const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]
  return (crc ^ 0xffffffff) >>> 0
}
function boundedMetadata(image_format,width,height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width<1 || height<1) throw invalid()
  if (width > imageMockPixelLimit || height > Math.floor(imageMockPixelLimit/width)) throw pixelLimit()
  return {image_format,width,height,decoded_pixels:width*height}
}

/** Header/structure verification occurs before any allocation by the browser decoder. */
export function inspectImageBytes(bytes,name) {
  if (!Buffer.isBuffer(bytes)) bytes=Buffer.from(bytes)
  if (bytes.length>imageMockByteLimit) throw byteLimit()
  if (/\.png$/i.test(name)) {
    if (bytes.length<33 || !bytes.subarray(0,8).equals(pngSignature)) throw invalid()
    let offset=8, metadata=null, idat=false, ended=false
    while(offset+12<=bytes.length) {
      const length=bytes.readUInt32BE(offset), end=offset+12+length
      if(end>bytes.length) throw invalid()
      const type=bytes.toString('ascii',offset+4,offset+8)
      if(crc32(bytes.subarray(offset+4,end-4))!==bytes.readUInt32BE(end-4))throw invalid()
      if(offset===8) {
        if(type!=='IHDR'||length!==13)throw invalid()
        metadata=boundedMetadata('PNG',bytes.readUInt32BE(offset+8),bytes.readUInt32BE(offset+12))
      } else if(type==='IHDR')throw invalid()
      if(['acTL','fcTL','fdAT'].includes(type))throw animated()
      if(type==='IDAT')idat=true
      if(type==='IEND') {
        if(length!==0||end!==bytes.length)throw invalid()
        ended=true;break
      }
      offset=end
    }
    if(!metadata||!idat||!ended)throw invalid()
    return metadata
  }
  if(!/\.jpe?g$/i.test(name))throw unsupported()
  if(bytes.length<4||bytes.readUInt16BE(0)!==0xffd8||bytes.readUInt16BE(bytes.length-2)!==0xffd9)throw invalid()
  let offset=2, metadata=null, scan=false, ended=false
  while(offset<bytes.length) {
    if(bytes[offset++]!==0xff)throw invalid()
    while(bytes[offset]===0xff)offset++
    const marker=bytes[offset++]
    if(marker===0xd9){
      if(offset!==bytes.length||!scan)throw invalid()
      ended=true;break
    }
    if(marker===0xd8||marker===0x00||marker===undefined)throw invalid()
    if(marker===1||marker>=0xd0&&marker<=0xd7)continue
    if(offset+2>bytes.length)throw invalid()
    const length=bytes.readUInt16BE(offset)
    if(length<2||offset+length>bytes.length)throw invalid()
    if(marker===0xe2 && bytes.toString('ascii',offset+2,offset+6)==='MPF\0')throw animated()
    if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)) {
      if(length<8||metadata)throw invalid()
      metadata=boundedMetadata('JPEG',bytes.readUInt16BE(offset+5),bytes.readUInt16BE(offset+3))
    }
    offset+=length
    if(marker===0xda){
      if(!metadata||length<6)throw invalid()
      scan=true
      // Entropy-coded bytes permit FF00 stuffing and restart markers only;
      // the next actual marker is parsed normally (including progressive scans).
      while(offset<bytes.length){
        if(bytes[offset]!==0xff){offset++;continue}
        const start=offset++
        while(bytes[offset]===0xff)offset++
        const next=bytes[offset]
        if(next===0||next>=0xd0&&next<=0xd7){offset++;continue}
        offset=start;break
      }
    }
  }
  if(!metadata||!ended)throw invalid()
  return metadata
}

// Serialize per local middleware process; each task owns and closes its isolated Chromium.
let queue=Promise.resolve()
async function decodeOrTransform(bytes,metadata,output) {
  const operation=async()=>{
    const available=chromiumExecutable()
    if(!available)throw unavailable()
    let browser
    try { browser=await available.chromium.launch({executablePath:available.executablePath,headless:true,timeout:15_000}) }
    catch {throw unavailable()}
    try {
      const context=await browser.newContext({offline:true})
      try {
        const page=await context.newPage()
        const result=await page.evaluate(async ({base64,metadata,output})=>{
          const data=Uint8Array.from(atob(base64),char=>char.charCodeAt(0))
          let bitmap
          try {bitmap=await createImageBitmap(new Blob([data],{type:metadata.image_format==='PNG'?'image/png':'image/jpeg'}),{imageOrientation:'from-image'})}
          catch {return {error:'decode'}}
          try {
            const same=bitmap.width===metadata.width&&bitmap.height===metadata.height
            const rotated=bitmap.width===metadata.height&&bitmap.height===metadata.width
            if(!same&&!rotated)return {error:'decode'}
            let width=bitmap.width,height=bitmap.height
            if(!output)return {width,height}
            if(output.resize){
              const maxWidth=Math.min(width,output.resize.max_width),maxHeight=Math.min(height,output.resize.max_height)
              if(maxWidth*height<=maxHeight*width){
                height=Math.max(1,Math.round(height*maxWidth/width));width=maxWidth
              }else{
                width=Math.max(1,Math.round(width*maxHeight/height));height=maxHeight
              }
            }
            const canvas=document.createElement('canvas')
            canvas.width=width;canvas.height=height
            const ctx=canvas.getContext('2d')
            if(!ctx)return {error:'canvas'}
            if(output.image_format==='JPEG'){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)}
            ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
            const blob=await new Promise(resolve=>canvas.toBlob(resolve,output.image_format==='PNG'?'image/png':'image/jpeg',output.quality))
            if(!blob || blob.size>10*1024*1024)return {error:'size'}
            const result=new Uint8Array(await blob.arrayBuffer())
            let binary=''
            for(let i=0;i<result.length;i+=65536)binary+=String.fromCharCode(...result.subarray(i,i+65536))
            return {base64:btoa(binary),width,height}
          } finally {bitmap.close()}
        },{base64:bytes.toString('base64'),metadata,output})
        if(result.error==='decode')throw invalid()
        if(result.error==='size')throw new ImageMockError(422,'OUTPUT_INVALID','The image output exceeds the local 10 MiB limit.')
        if(result.error)throw new ImageMockError(422,'OUTPUT_INVALID','The local image could not be encoded.')
        return output ? {bytes:Buffer.from(result.base64,'base64'),width:result.width,height:result.height} : {width:result.width,height:result.height}
      } finally {await context.close().catch(()=>{})}
    } catch (error) {
      if(error instanceof ImageMockError)throw error
      throw unavailable()
    } finally {await browser.close().catch(()=>{})}
  }
  const task=queue.then(operation)
  queue=task.catch(()=>{})
  return task
}
export async function readImage(bytes,name) {
  const buffer=Buffer.from(bytes)
  const metadata=inspectImageBytes(buffer,name)
  const decoded=await decodeOrTransform(buffer,metadata)
  return boundedMetadata(metadata.image_format,decoded.width,decoded.height)
}
export function imageFileFromVerified(owner,bytes,name,metadata) {
  return {owner,bytes,dto:{id:randomUUID(),original_name:name,media_kind:'IMAGE',size_bytes:bytes.length,...metadata,
    state:'COMPLETE',created_at:now(),expires_at:null,availability:{can_download:true,reason:null},
    validation:{state:'PASSED',safe_message:null}}}
}
export async function imageFileRecord(owner,bytes,name) {
  return imageFileFromVerified(owner,bytes,name,await readImage(bytes,name))
}
export async function executeImageOperation(bytes,operation,parameters) {
  const format=bytes.subarray(0,8).equals(pngSignature)?'PNG':'JPEG'
  const metadata=inspectImageBytes(bytes,format==='PNG'?'input.png':'input.jpg')
  let image_format,quality,resize
  if(operation==='resize'){
    const {max_width,max_height}=parameters
    if(![max_width,max_height].every(v=>Number.isSafeInteger(v)&&v>=1&&v<=imageMockPixelLimit))throw invalid()
    resize={max_width,max_height}
    image_format='PNG'
  }else if(operation==='export'){
    image_format=parameters.format
    if(image_format==='JPEG'&&Number.isInteger(parameters.quality)&&parameters.quality>=1&&parameters.quality<=100)quality=parameters.quality/100
    else if(image_format!=='PNG'||Object.hasOwn(parameters,'quality'))throw invalid()
  }else throw new ImageMockError(422,'INPUT_KIND_MISMATCH','This operation does not accept images.')
  const output={image_format,quality,resize}
  const encoded=await decodeOrTransform(bytes,metadata,output)
  const verified=inspectImageBytes(encoded.bytes,image_format==='PNG'?'output.png':'output.jpg')
  if(verified.width!==encoded.width||verified.height!==encoded.height||verified.image_format!==image_format)throw new ImageMockError(422,'OUTPUT_INVALID','The encoded image does not match the requested dimensions.')
  return {bytes:encoded.bytes,...verified}
}
