import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { decodeInputCapabilities, fileAccept, readImageMetadata, validFileExtension } from '../../src/contracts/capabilities.ts';
import { connectionError, defaultsFor, graphPayload, supportsOperation, validateDraft } from '../../src/workflows/graph.ts';
import { decodeRunSnapshot } from '../../src/runs/model.ts';

// Synthetic contract shapes; no API or live account is used by these tests.
const caps = { supported_input_kinds: ['CSV', 'IMAGE'], supported_image_formats: ['PNG', 'JPEG'], max_image_pixels: 20_000_000, max_upload_bytes: 10_485_760 };
const image = { media_kind: 'IMAGE', image_format: 'PNG', width: 800, height: 600, decoded_pixels: 480_000 };
const operation = (code, kind = 'IMAGE', version = 1) => ({ id: `${kind}-${code}-${version}`, code, title: code, description: '', version, input_kind: kind, output_kind: kind, parameter_contract: {} });
const block = (id, operation, parameters = defaultsFor(operation)) => ({ id, position: { x: 0, y: 0 }, data: { title: operation.title, operationId: operation.id, operation, parameters } });
const edge = { id: 'a:b', source: 'a', target: 'b' };

test('legacy capabilities gate IMAGE; advertised formats and size limits are preserved', () => {
  assert.deepEqual(decodeInputCapabilities({}).kinds, ['CSV']);
  assert.deepEqual(decodeInputCapabilities({ ...caps, supported_image_formats: [] }).kinds, ['CSV']);
  const decoded = decodeInputCapabilities(caps);
  assert.deepEqual(decoded.kinds, ['CSV', 'IMAGE']);
  assert.equal(decoded.maxUploadBytes, 10_485_760);
  assert.equal(decoded.maxImagePixels, 20_000_000);
  assert.match(fileAccept('IMAGE', decoded.imageFormats), /\.png/);
  assert.ok(validFileExtension('photo.JPEG', 'IMAGE', decoded.imageFormats));
  assert.ok(!validFileExtension('photo.gif', 'IMAGE', decoded.imageFormats));
  assert.ok(!validFileExtension('photo.png', 'CSV', decoded.imageFormats));
  assert.equal(fileAccept('CSV', []), '.csv,text/csv');
});

test('IMAGE Resize/Export validates whole-number bounds and serializes PNG without JPEG quality', () => {
  const resize = operation('resize'), imageExport = operation('export');
  assert.ok(supportsOperation(resize));
  assert.ok(supportsOperation(imageExport));
  assert.ok(supportsOperation(operation('export', 'CSV')));
  assert.ok(!supportsOperation(operation('export', 'IMAGE', 2)));
  const nodes = [block('a', resize, { max_width: '800', max_height: '600' }), block('b', imageExport, { format: 'JPEG', quality: '85' })];
  assert.deepEqual(validateDraft('Image test', nodes, [edge]), []);
  assert.deepEqual(graphPayload(nodes, [edge]).nodes.map(node => node.parameters), [{ max_width: 800, max_height: 600 }, { format: 'JPEG', quality: 85 }]);
  nodes[1].data.parameters = { format: 'PNG', quality: '85' };
  assert.deepEqual(graphPayload(nodes, [edge]).nodes[1].parameters, { format: 'PNG' });
  nodes[0].data.parameters.max_width = '800.5';
  assert.ok(validateDraft('Image test', nodes, [edge]).some(problem => problem.path.endsWith('max_width')));
  nodes[1].data.parameters = { format: 'JPEG', quality: '101' };
  assert.ok(validateDraft('Image test', nodes, [edge]).some(problem => problem.path.endsWith('quality')));
  assert.match(connectionError([nodes[0], block('b', operation('export', 'CSV'))], [], 'a', 'b'), /matching input/);
});

test('validated IMAGE metadata is shown; legacy run snapshots remain readable', async () => {
  assert.deepEqual(readImageMetadata(image), { format: 'PNG', width: 800, height: 600, pixels: 480_000 });
  assert.throws(() => readImageMetadata({ ...image, decoded_pixels: 480_001 }));
  const { scenarios } = JSON.parse(await readFile(new URL('../../fixtures/ui-scenarios.json', import.meta.url), 'utf8'));
  const source = scenarios.map(scenario => scenario.response).find(response => response?.workflow && response?.results?.length);
  assert.ok(source);
  const legacy = decodeRunSnapshot(source);
  assert.equal(legacy.input.image, null);
  const snapshot = structuredClone(source);
  Object.assign(snapshot.input, image);
  snapshot.intermediate_files = [structuredClone(snapshot.results[0])];
  Object.assign(snapshot.intermediate_files[0].upload, image, { id: 'synthetic-image-intermediate' });
  Object.assign(snapshot.results[0].upload, { ...image, image_format: 'JPEG' });
  const decoded = decodeRunSnapshot(snapshot);
  assert.equal(decoded.input.image.width, 800);
  assert.equal(decoded.intermediateFiles[0].file.image.format, 'PNG');
  assert.equal(decoded.results[0].file.image.format, 'JPEG');
  delete snapshot.results[0].upload.width;
  assert.equal(decodeRunSnapshot(snapshot).results[0].file.image, null);
});
