import assert from 'node:assert/strict'
import { test } from 'node:test'
import { csvPreviewLimit, decodePreview, fileAction, imagePreviewLimit, parseCsvPreview, PreviewDataError } from '../../src/runs/preview-model.ts'
import { decodeRunSnapshot } from '../../src/runs/model.ts'
import { readFile } from 'node:fs/promises'

const base = {
  state: 'COMPLETE', availability: { can_download: true }, expires_at: null,
  size_bytes: csvPreviewLimit, media_kind: 'CSV', image_format: null,
  width: null, height: null, decoded_pixels: null,
}

test('BE-14.7 · metadata gate preserves download-only and unavailable states', async () => {
  assert.equal(fileAction(base), 'preview-csv')
  for (const size_bytes of [0, null, csvPreviewLimit + 1]) assert.equal(fileAction({ ...base, size_bytes }), 'download-only')
  for (const patch of [
    { state: 'EXPIRED' }, { state: null }, { availability: { can_download: false } },
    { expires_at: undefined }, { expires_at: 'invalid' }, { expires_at: new Date(500).toISOString() },
  ]) assert.equal(fileAction({ ...base, ...patch }, 500), 'unavailable')
  const image = { ...base, size_bytes: imagePreviewLimit, media_kind: 'IMAGE', image_format: 'PNG',
    width: 4000, height: 2000, decoded_pixels: 8_000_000 }
  assert.equal(fileAction(image), 'preview-image')
  assert.equal(fileAction({ ...image, image_format: 'JPEG' }), 'preview-image')
  for (const patch of [
    { image_format: 'WEBP' }, { size_bytes: imagePreviewLimit + 1 }, { decoded_pixels: 8_000_001 },
    { decoded_pixels: 8_000_000, height: 1000 }, { width: null },
  ]) assert.equal(fileAction({ ...image, ...patch }), 'download-only')
  const fixture = JSON.parse(await readFile(new URL('../../fixtures/ui-scenarios.json', import.meta.url), 'utf8'))
  const snapshot = fixture.scenarios.find(item => item.id === 'run-completed').response
  snapshot.results[0].upload.size_bytes = null
  const decoded = decodeRunSnapshot(snapshot).results[0].file
  assert.equal(decoded.bytes, null)
  assert.equal(decoded.previewMetadata.state, 'COMPLETE')
  assert.equal(fileAction(decoded.previewMetadata), 'download-only')
})

test('BE-14.7 · semicolon, BOM, quoted delimiters/newlines, escaped quotes, plain text', () => {
  const csv = '\uFEFFid;note\r\n1;"single;field"\r\n2;"one\r\ntwo"\r\n3;"a ""quote"""\r\n4;"<b>plain text</b>"\r\n'
  assert.deepEqual(parseCsvPreview(csv), { header: ['id', 'note'], rows: [
    ['1', 'single;field'], ['2', 'one\r\ntwo'], ['3', 'a "quote"'], ['4', '<b>plain text</b>'],
  ], truncated: false })
  assert.deepEqual(parseCsvPreview('id,price\r\n'), { header: ['id', 'price'], rows: [], truncated: false })
  assert.deepEqual(parseCsvPreview('"id;code",note\n"1;2",""\n').rows, [['1;2', '']])
})

test('BE-14.7 · limit logical records to 50 and fail closed on malformed CSV', () => {
  const csv = 'id,price\r\n' + Array.from({ length: 51 }, (_, n) => `${n + 1},${n + 10}\r\n`).join('')
  const preview = parseCsvPreview(csv)
  assert.equal(preview.rows.length, 50)
  assert.deepEqual(preview.rows.at(-1), ['50', '59'])
  assert.equal(preview.truncated, true)
  for (const malformed of ['', 'a,b\n1,"unclosed', 'a,b\n1,"quoted"tail', 'a,b\n1', csv + '52,"invalid']) {
    assert.throws(() => parseCsvPreview(malformed), PreviewDataError)
  }
})

test('BE-14.7 · verify actual response MIME, size and UTF-8 before parsing', async () => {
  const blob = new Blob(['a,b\n1,2\n'], { type: 'text/csv;charset=utf-8' })
  const file = { ...base, size_bytes: blob.size }
  const signal = new AbortController().signal
  assert.deepEqual((await decodePreview(blob, file, signal)).value.rows, [['1', '2']])
  await assert.rejects(decodePreview(new Blob([blob], { type: 'text/html' }), file, signal), PreviewDataError)
  await assert.rejects(decodePreview(blob, { ...file, size_bytes: blob.size + 1 }, signal), PreviewDataError)
  const invalid = new Blob([new Uint8Array([0xff, 0xff])], { type: 'text/csv' })
  await assert.rejects(decodePreview(invalid, { ...file, size_bytes: invalid.size }, signal), PreviewDataError)
})

test('BE-14.7 · PNG and JPEG header dimensions/MIME are checked before pixel decode', async () => {
  const signal = new AbortController().signal
  let decodes = 0, releases = 0
  const original = globalThis.createImageBitmap
  try {
    for (const [fileName, image_format, mime, width, height] of [
      ['landscape.png', 'PNG', 'image/png', 1600, 1200], ['portrait.jpg', 'JPEG', 'image/jpeg', 600, 1200],
    ]) {
      const buffer = await readFile(new URL('../../fixtures/image/' + fileName, import.meta.url))
      const blob = new Blob([buffer], { type: mime })
      const file = { ...base, size_bytes: blob.size, media_kind: 'IMAGE', image_format, width, height, decoded_pixels: width * height }
      globalThis.createImageBitmap = async () => {
        decodes++
        return { width, height, close() { releases++ } }
      }
      const before = decodes
      await assert.rejects(decodePreview(blob, { ...file, width: width / 2, decoded_pixels: width / 2 * height }, signal), PreviewDataError)
      await assert.rejects(decodePreview(new Blob([buffer], { type: 'text/plain' }), file, signal), PreviewDataError)
      assert.equal(decodes, before)
      assert.deepEqual(await decodePreview(blob, file, signal), { kind: 'image', blob, width, height })
      assert.equal(decodes, before + 1)
      assert.equal(releases, decodes)
    }
  } finally {
    if (original === undefined) delete globalThis.createImageBitmap
    else globalThis.createImageBitmap = original
  }
})

test('BE-14.7 · choose a consistent delimiter, reject genuinely ambiguous layouts', () => {
  const semicolon = parseCsvPreview('full,name;price\nAlice;12\n')
  assert.deepEqual(semicolon.header, ['full,name', 'price'])
  assert.deepEqual(semicolon.rows, [['Alice', '12']])
  const comma = parseCsvPreview('full;name,price\nAlice,12\n')
  assert.deepEqual(comma.header, ['full;name', 'price'])
  assert.deepEqual(comma.rows, [['Alice', '12']])
  for (const ambiguous of ['full,name;price\nSmith, John;12\n', 'id,foo;bar\n', 'a;b,c\n1;2,3\n']) {
    assert.throws(() => parseCsvPreview(ambiguous), PreviewDataError)
  }
  assert.deepEqual(parseCsvPreview('name\nAlice\nBob\n'), { header: ['name'], rows: [['Alice'], ['Bob']], truncated: false })
  assert.deepEqual(parseCsvPreview('note\nHello, world\n').rows, [['Hello, world']])
  assert.deepEqual(parseCsvPreview('"note, text"\n"Hello; world"\n').rows, [['Hello; world']])
  assert.throws(() => parseCsvPreview('a,b\n1\n'), PreviewDataError)
})
