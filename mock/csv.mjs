const utf8 = new TextDecoder('utf-8', { fatal: true })

export function readCsv(bytes) {
  const input = utf8.decode(bytes)
  const records = []
  let record = []
  let field = ''
  let quoted = false
  let closedQuote = false
  const pushField = () => { record.push(field); field = ''; closedQuote = false }
  const pushRecord = () => { pushField(); records.push(record); record = [] }

  for (let index = 0; index < input.length; index++) {
    const value = input[index]
    if (quoted) {
      if (value !== '"') field += value
      else if (input[index + 1] === '"') { field += '"'; index++ }
      else { quoted = false; closedQuote = true }
    } else if (value === ',') pushField()
    else if (value === '\r' || value === '\n') {
      if (value === '\r' && input[index + 1] === '\n') index++
      // Match the executor's skip_empty_lines: physical blank lines are not
      // records, but a quoted empty cell (closedQuote) is a real one.
      if (record.length || field || closedQuote) pushRecord()
    } else if (closedQuote) throw new Error('Unexpected content after a quoted field.')
    else if (value === '"') {
      if (field) throw new Error('Unexpected quote in an unquoted field.')
      quoted = true
    } else field += value
  }
  if (quoted) throw new Error('An input field has an unclosed quote.')
  if (record.length || field || closedQuote) pushRecord()
  const [columns, ...rows] = records
  // Empty names are invalid; whitespace alone remains a real field name in the backend contract.
  if (!columns?.length || columns.some(column => !column.length) || new Set(columns).size !== columns.length) {
    throw new Error('The file must have a valid CSV header.')
  }
  if (rows.some(row => row.length !== columns.length)) {
    throw new Error('Rows must have the same number of columns as the header.')
  }
  return { columns, rows, delimiter: ',' }
}

export function writeCsv({ columns, rows, delimiter }) {
  const escape = field => field.length === 0 || field.includes(delimiter) || /["\r\n]/.test(field)
    ? '"' + field.replaceAll('"', '""') + '"' : field
  return Buffer.from([columns, ...rows].map(row => row.map(escape).join(delimiter)).join('\n') + '\n')
}

export function applyOperation(code, parameters, data) {
  const { columns, rows } = data
  if (code === 'validate') {
    const missing = parameters.required_columns.filter(column => !columns.includes(column))
    if (missing.length) throw new Error('Missing required columns: ' + missing.join(', '))
    return data
  }
  if (code === 'filter') {
    const index = columns.indexOf(parameters.column)
    if (index < 0) throw new Error('Filter column is missing: ' + parameters.column)
    const filtered = rows.filter(row => {
      const raw = row[index].trim()
      const number = Number(raw)
      if (!raw || !Number.isFinite(number)) throw new Error('Filter column contains a non-numeric value.')
      if (parameters.operator === 'GT') return number > parameters.value
      if (parameters.operator === 'LT') return number < parameters.value
      return number === parameters.value
    })
    return { ...data, rows: filtered }
  }
  if (code === 'transform') {
    if (!columns.includes(parameters.source)) throw new Error('Source column is missing: ' + parameters.source)
    if (parameters.source !== parameters.target && columns.includes(parameters.target)) {
      throw new Error('The target column already exists.')
    }
    return { ...data, columns: columns.map(column => column === parameters.source ? parameters.target : column) }
  }
  if (code === 'export') return { ...data, delimiter: parameters.delimiter }
  throw new Error('The operation is unavailable.')
}
