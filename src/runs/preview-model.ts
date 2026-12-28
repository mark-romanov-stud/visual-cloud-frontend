/** Validated wire metadata, retained so every action rechecks the same
 * availability, expiry, format and size supplied by the run record. */
export interface PreviewMetadata {
  state: string | null;
  availability: { can_download: boolean };
  expires_at: string | null | undefined;
  size_bytes: number | null;
  media_kind: string;
  image_format: string | null;
  width: number | null;
  height: number | null;
  decoded_pixels: number | null;
}

export type FileAction = 'unavailable' | 'download-only' | 'preview-csv' | 'preview-image';
export const previewRecordLimit = 50;
export const csvPreviewLimit = 1_048_576;
export const imagePreviewLimit = 5_242_880;
export const imagePreviewPixelLimit = 8_000_000;

function positiveInt(value: number | null): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function fileAction(file: PreviewMetadata, now: number | null = Date.now()): FileAction {
  if (file.state !== 'COMPLETE' || file.availability.can_download !== true ||
      (file.expires_at !== null && !(typeof file.expires_at === 'string' && Number.isFinite(Date.parse(file.expires_at)) && (now === null || Date.parse(file.expires_at) > now)))) {
    return 'unavailable';
  }
  const { size_bytes: bytes, width, height, decoded_pixels: pixels } = file;
  if (!positiveInt(bytes)) return 'download-only';
  if (file.media_kind === 'CSV' && bytes <= csvPreviewLimit) return 'preview-csv';
  if (file.media_kind === 'IMAGE' && (file.image_format === 'PNG' || file.image_format === 'JPEG') &&
      bytes <= imagePreviewLimit && positiveInt(width) && positiveInt(height) && positiveInt(pixels) &&
      pixels <= imagePreviewPixelLimit && width * height === pixels) return 'preview-image';
  return 'download-only';
}

export class PreviewDataError extends Error {
  constructor() { super('This file cannot be safely previewed.'); }
}

export interface CsvPreview {
  header: string[];
  rows: string[][];
  truncated: boolean;
}

type CsvDelimiter = ',' | ';';

interface CsvCandidate {
  preview: CsvPreview | null;
  headerColumns: number | null;
}

function tryCsvCandidate(text: string, delimiter: CsvDelimiter): CsvCandidate {
  let headerColumns: number | null = null;
  try {
    const preview = parseDelimitedCsv(text, delimiter, columns => { headerColumns = columns; });
    return { preview, headerColumns };
  } catch (error) {
    if (!(error instanceof PreviewDataError)) throw error;
    return { preview: null, headerColumns };
  }
}

/** Validate both supported delimiters across the entire bounded payload before
 * choosing. A first-row punctuation count cannot distinguish incidental text
 * from a real separator. Never silently choose between two plausible tables. */
export function parseCsvPreview(source: string): CsvPreview {
  const text = source.replace(/^\uFEFF/, '');
  const comma = tryCsvCandidate(text, ',');
  const semicolon = tryCsvCandidate(text, ';');
  const multi = [comma, semicolon].filter(candidate => (candidate.preview?.header.length ?? 0) > 1);
  if (multi.length === 1 && multi[0].preview !== null) return multi[0].preview;
  if (multi.length > 1) throw new PreviewDataError();
  if (comma.preview && semicolon.preview) return comma.preview;
  // A single-column interpretation must not hide an inconsistent table
  // whose header indicated the other delimiter. Otherwise one-column files
  // with incidental punctuation in their data remain valid.
  if (comma.preview && (semicolon.headerColumns ?? 0) <= 1) return comma.preview;
  if (semicolon.preview && (comma.headerColumns ?? 0) <= 1) return semicolon.preview;
  throw new PreviewDataError();
}

/** Parse an entire bounded UTF-8 payload before displaying anything. Retain at
 * most the header and 50 logical records, not 50 physical lines. */
function parseDelimitedCsv(text: string, delimiter: CsvDelimiter, reportHeader: (width: number) => void): CsvPreview {
  let header: string[] | null = null;
  const rows: string[][] = [];
  let row: string[] = [], cell = '';
  let state: 'start' | 'unquoted' | 'quoted' | 'after-quote' = 'start';
  let truncated = false;
  let retainedCells = 0;
  function endCell() {
    row.push(cell);
    cell = '';
    state = 'start';
  }
  function endRecord() {
    endCell();
    if (header === null) reportHeader(row.length);
    else if (row.length !== header.length) throw new PreviewDataError();
    // A pathological wide CSV may fit in the byte budget yet be impractical
    // to render as DOM cells. Fall back to the full download in that case.
    if (header === null || rows.length < previewRecordLimit) {
      retainedCells += row.length;
      if (retainedCells > 20_000) throw new PreviewDataError();
      if (header === null) header = row;
      else rows.push(row);
    } else truncated = true;
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (state === 'quoted') {
      if (char === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else state = 'after-quote';
      } else cell += char;
      continue;
    }
    if (char === delimiter) { endCell(); continue; }
    if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endRecord();
      continue;
    }
    if (state === 'after-quote' || (char === '"' && state !== 'start')) throw new PreviewDataError();
    if (char === '"') state = 'quoted';
    else {
      cell += char;
      state = 'unquoted';
    }
  }
  if (state === 'quoted') throw new PreviewDataError();
  if (state !== 'start' || row.length > 0) endRecord();
  if (header === null) throw new PreviewDataError();
  return { header, rows, truncated };
}

function imageDimensions(bytes: Uint8Array, format: string): [number, number] {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (format === 'PNG') {
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length < 33 || signature.some((byte, i) => bytes[i] !== byte) ||
        data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452) throw new PreviewDataError();
    return [data.getUint32(16), data.getUint32(20)];
  }
  if (format !== 'JPEG' || bytes.length < 4 || data.getUint16(0) !== 0xffd8) throw new PreviewDataError();
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) break;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === undefined || marker === 0xda || marker === 0xd9 || marker === 0x00) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) break;
    const length = data.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) break;
    // SOF markers contain the raster dimensions before any pixel decoding.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8) break;
      return [data.getUint16(offset + 5), data.getUint16(offset + 3)];
    }
    offset += length;
  }
  throw new PreviewDataError();
}

export type PreviewPayload = { kind: 'csv'; value: CsvPreview } | { kind: 'image'; blob: Blob; width: number; height: number };

export async function decodePreview(blob: Blob, file: PreviewMetadata, signal: AbortSignal, now: number | null = Date.now()): Promise<PreviewPayload> {
  const action = fileAction(file, now);
  const bytes = file.size_bytes;
  if (bytes === null || blob.size !== bytes || blob.size > (action === 'preview-csv' ? csvPreviewLimit : imagePreviewLimit)) {
    throw new PreviewDataError();
  }
  const mime = blob.type.split(';', 1)[0].trim().toLowerCase();
  if (action === 'preview-csv') {
    if (mime !== 'text/csv') throw new PreviewDataError();
    const data = await blob.arrayBuffer();
    signal.throwIfAborted();
    try { return { kind: 'csv', value: parseCsvPreview(new TextDecoder('utf-8', { fatal: true }).decode(data)) }; }
    catch { throw new PreviewDataError(); }
  }
  const format = file.image_format;
  if (action !== 'preview-image' || (format !== 'PNG' && format !== 'JPEG') || mime !== (format === 'PNG' ? 'image/png' : 'image/jpeg')) {
    throw new PreviewDataError();
  }
  const data = new Uint8Array(await blob.arrayBuffer());
  signal.throwIfAborted();
  const [width, height] = imageDimensions(data, format);
  if (width !== file.width || height !== file.height || width * height !== file.decoded_pixels ||
      width * height > imagePreviewPixelLimit) throw new PreviewDataError();
  // Decode only after validating the byte cap, format signature, and dimensions.
  // Never create a display URL for a malformed image.
  try {
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'none' });
    try {
      signal.throwIfAborted();
      if (bitmap.width !== width || bitmap.height !== height) throw new PreviewDataError();
    } finally { bitmap.close(); }
  } catch (error) {
    if (signal.aborted) throw error;
    throw new PreviewDataError();
  }
  return { kind: 'image', blob, width, height };
}
