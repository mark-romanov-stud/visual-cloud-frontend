// Local mock contract mirror of uploads json-to-csv helper, backend 1053487.
// Browser and connected mode send the raw file; only the local server converts.
const maxUploadBytes = 10 * 1024 * 1024;
export class JsonImportError extends Error {
  constructor(code) {
    super(code === 'UPLOAD_TOO_LARGE' ? 'Choose a file up to 10 MiB.' : 'The file is not a valid JSON array of flat records with a consistent unique schema.');
    this.code = code;
    this.status = code === 'UPLOAD_TOO_LARGE' ? 413 : 422;
  }
}
export function importedCsvName(name) {
  return name.slice(0, -5).slice(0, 246).replace(/[\uD800-\uDBFF]$/, '') + '.json.csv';
}

function invalid() {
  throw new JsonImportError('INVALID_JSON');
}

function decode(content) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    return invalid();
  }
}

// JSON strings already pay for both enclosing quotes and an escape per literal quote.
// CSV can therefore fit in the original byte budget, even for one large quoted field.
function csvWriter(capacity) {
  const csv = Buffer.alloc(capacity);
  let length = 0;

  function byte(value) {
    if (length >= capacity) throw new JsonImportError('UPLOAD_TOO_LARGE');
    csv[length++] = value;
  }

  function field(value) {
    // Quote empty cells so a single empty value is not skipped as a blank line.
    // A literal U+FEFF in the first header must not become the CSV byte-order mark.
    if (!value || /[",\r\n]|^\uFEFF/.test(value)) {
      byte(34);
      for (const b of Buffer.from(value)) {
        if (b === 34) byte(34);
        byte(b);
      }
      byte(34);
    } else {
      const size = Buffer.byteLength(value);
      if (length + size > capacity) throw new JsonImportError('UPLOAD_TOO_LARGE');
      length += csv.write(value, length);
    }
  }

  function row(values) {
    let first = true;
    for (const value of values) {
      if (value === undefined) invalid();
      if (!first) byte(44);
      field(value);
      first = false;
    }
    byte(10);
  }

  return { row, finish: () => csv.subarray(0, length) };
}

export function jsonToCsv(content) {
  if (content.length > maxUploadBytes) throw new JsonImportError('UPLOAD_TOO_LARGE');
  const text = decode(content);
  const csv = csvWriter(content.length);
  const columns = new Map();
  const scalar = /true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  let pos = 0;

  function skipWhitespace() {
    while (text[pos] === ' ' || text[pos] === '\n' || text[pos] === '\r' || text[pos] === '\t') pos++;
  }

  function take(token) {
    skipWhitespace();
    if (text[pos] !== token) return false;
    pos++;
    return true;
  }

  function string() {
    if (!take('"')) invalid();
    const start = pos - 1;
    while (pos < text.length && text[pos] !== '"') {
      if (text[pos] === '\\') pos++;
      pos++;
    }
    if (pos >= text.length) invalid();
    let value;
    try {
      value = JSON.parse(text.slice(start, ++pos));
    } catch {
      return invalid();
    }
    // Reject NUL (not accepted by CSV) and unpaired surrogates (lossy UTF-8 conversion).
    if (typeof value !== 'string' || value.includes('\0') || /[\uD800-\uDFFF]/u.test(value)) invalid();
    return value;
  }

  function cell() {
    if (!take(':')) invalid();
    skipWhitespace();
    if (text[pos] === '"') return string();
    scalar.lastIndex = pos;
    const token = scalar.exec(text)?.[0];
    if (!token || (token !== 'true' && token !== 'false' && !Number.isFinite(Number(token)))) invalid();
    pos = scalar.lastIndex;
    return token; // Preserve exact integer and decimal spellings instead of reserializing IEEE-754 values.
  }

  // Parse one flat object at a time. Parsing the array as JS objects would silently
  // collapse duplicate names, reorder integer-like names and retain every row.
  if (!take('[')) invalid();
  do {
    if (!take('{')) invalid();
    const first = columns.size === 0;
    const values = [];
    do {
      const name = string();
      if (!name) invalid();
      if (first && !columns.has(name)) columns.set(name, columns.size);
      const index = columns.get(name);
      if (index === undefined || values[index] !== undefined) invalid();
      values[index] = cell();
    } while (take(','));
    if (!take('}') || values.length !== columns.size) invalid();
    if (first) csv.row(columns.keys());
    csv.row(values);
  } while (take(','));
  if (!take(']')) invalid();
  skipWhitespace();
  if (pos !== text.length) invalid();
  return csv.finish();
}
