import { Buffer } from 'node:buffer'
import { crc32, deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

export const fixture = name => fileURLToPath(new URL(`../../../fixtures/${name}`, import.meta.url))
export const imageFixture = name => fixture(`image/${name}`)
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex')

function chunk(type, body) {
  const name = Buffer.from(type, 'ascii')
  const header = Buffer.alloc(8)
  const checksum = Buffer.alloc(4)
  header.writeUInt32BE(body.length)
  name.copy(header, 4)
  checksum.writeUInt32BE(crc32(Buffer.concat([name, body])))
  return Buffer.concat([header, body, checksum])
}

/** Synthetic 1-bit grayscale PNG: valid CRCs and compressed scanlines; no photo data. */
export function png(width, height, animated = false) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 1 // bit depth, grayscale color type (0)
  const idat = deflateSync(Buffer.alloc((Math.ceil(width / 8) + 1) * height))
  const extra = []
  if (animated) {
    const animation = Buffer.alloc(8)
    animation.writeUInt32BE(1) // one animation frame, infinite loop
    const frame = Buffer.alloc(26)
    frame.writeUInt32BE(width, 4)
    frame.writeUInt32BE(height, 8)
    frame.writeUInt16BE(1, 20)
    frame.writeUInt16BE(100, 22)
    extra.push(chunk('acTL', animation), chunk('fcTL', frame))
  }
  return Buffer.concat([pngSignature, chunk('IHDR', ihdr), ...extra, chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
}

export function invalidImages(maxPixels) {
  const width = Math.floor(Math.sqrt(maxPixels)) + 1
  return [
    { name: 'unsupported.png', mimeType: 'image/png', buffer: Buffer.from('not an image'), status: 415, code: 'UNSUPPORTED_FILE_TYPE' },
    { name: 'malformed.png', mimeType: 'image/png', buffer: png(1, 1).subarray(0, 40), status: 422, code: 'IMAGE_INVALID' },
    { name: 'malformed.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('ffd8ffe000104a46494600', 'hex'), status: 422, code: 'IMAGE_INVALID' },
    { name: 'animated.png', mimeType: 'image/png', buffer: png(1, 1, true), status: 422, code: 'IMAGE_ANIMATION_UNSUPPORTED' },
    { name: 'pixel-limit.png', mimeType: 'image/png', buffer: png(width, width), status: 422, code: 'IMAGE_PIXEL_LIMIT_EXCEEDED' },
  ]
}
