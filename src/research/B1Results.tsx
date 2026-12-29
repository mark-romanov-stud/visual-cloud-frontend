import { Button, IconButton } from '@mui/material'
import { Check, CheckCircle2, Clock3, CircleX, ChevronDown, ChevronRight, FileSpreadsheet, Image as ImageIcon } from 'lucide-react'
import { Fragment, useState } from 'react'
import b1 from '../../fixtures/research-b1-full-cost.json'
import { displayWorkload, exportResearch, workload } from './observed-model'

import { b1Rows } from './evidence'

type B1Row = typeof b1Rows[number]
type Format = 'ALL' | 'CSV' | 'IMAGE'
const formats: readonly [Format,string][] = [['ALL','All'],['CSV','CSV'],['IMAGE','Image']]
const statuses: Record<string, { label: string; tone: string }> = {
  CONFIRMED: { label: 'Confirmed', tone: 'success' },
  COST_UNCONFIRMED: { label: 'Cost unverified', tone: 'warning' },
  TIME_FAILED: { label: 'Time exceeded', tone: 'danger' },
}
const sources: Record<string, string> = {
  FINAL_CONTROL_2026_12_24: 'Final control · 24 Dec 2026',
  SMALL_CSV_SPACED_LIVE: 'Small CSV spaced live series',
  GROUPED_IMAGE_LIVE_SPACE: 'Grouped IMAGE live series',
  LOCAL_ARCHIVE_AUDIT: 'Local archive audit',
}
const rowKey = (row: Pick<B1Row, 'scenario' | 'volume' | 'arrival'>) => `${row.scenario}-${row.volume}-${row.arrival}`
const rowTitle = (row: B1Row) => `${row.scenario} · ${displayWorkload(workload(row))}`

function Ratio({ value }: { value: number | null }) {
  return value == null
    ? <span className="muted"><span aria-hidden="true">—</span><span className="observed-sr">Not confirmed</span></span>
    : <span className={`observed-number${value > b1.threshold ? ' danger' : ''}`} title={`Unrounded ratio: ${value}`}>{value.toFixed(4)}×</span>
}

function B1Review({ row }: { row: B1Row }) {
  const c = row.configuration
  const status = statuses[row.status] ?? { label: row.status, tone: '' }
  const limit = b1.threshold.toFixed(2) + '×'
  const costDifference = row.costRatioUpper == null ? null : (row.costRatioUpper - 1) * 100
  const note = row.status === 'CONFIRMED' && costDifference != null
    ? `Both ratios met the ${limit} limit. The upper cost estimate was ${Math.abs(costDifference).toFixed(2)}% ${costDifference >= 0 ? 'above' : 'below'} the lowest fixed-mode estimate.`
    : row.status === 'TIME_FAILED' ? `Time ratio exceeded the ${limit} limit; a full-cost upper ratio is not confirmed.`
      : `The time ratio met the ${limit} limit, but the full-cost upper ratio is not confirmed.`
  return <section className="observed-inline-detail observed-b1-detail" id={`b1-detail-${rowKey(row)}`} aria-label={rowTitle(row)}>
    <h3>Comparison configuration · {c.sourceGroup}</h3>
    <dl className="observed-review-facts" aria-label="Comparison configuration">
      <div><dt>Observations per mode</dt><dd>{c.observationsPerMode}</dd></div>
      <div><dt>Policy version</dt><dd>v{c.policyVersion}</dd></div>
      <div><dt>Series (UTC)</dt><dd>{c.plannedSeriesUtc}</dd></div>
      <div><dt>Fastest fixed mode</dt><dd>{c.fastestFixed}</dd></div>
    </dl>
    <details className="observed-exact-evidence">
        <summary title={row.source}>
          <span className="observed-b1-note">{note}</span>
          <span className="observed-evidence-line">Evidence · {sources[row.source] ?? row.source}</span><span className="observed-sr"> · Exact evidence</span>
        </summary>
        <dl className="observed-review-facts">
          <div><dt>Time ratio (unrounded)</dt><dd>{row.timeRatio ?? 'Not confirmed'}</dd></div>
          <div><dt>Cost ratio, upper estimate (unrounded)</dt><dd>{row.costRatioUpper ?? 'Not confirmed'}</dd></div>
          <div><dt>Time comparison</dt><dd>{c.timeComparison}</dd></div>
          <div><dt>Fixed / Balanced median (ms)</dt><dd>{c.fixedMedianMs} / {c.balancedMedianMs}</dd></div>
          <div><dt>Observed Balanced range (ms)</dt><dd>{c.balancedRangeMs.join('–')}</dd></div>
          <div><dt>Cost comparison</dt><dd>{c.costComparison}</dd></div>
          <div><dt>Lambda lower bound (µUSD)</dt><dd>{c.lambdaLowerMicroUsd ?? 'Not reported'}</dd></div>
          <div><dt>Balanced upper bound (µUSD)</dt><dd>{c.balancedUpperMicroUsd ?? 'Not reported'}</dd></div>
          <div><dt>Source group</dt><dd>{c.source} · {c.sourceGroup}</dd></div>
          <div><dt>Threshold</dt><dd>≤ {b1.threshold}× for both ratios</dd></div>
          <div><dt>Result</dt><dd className={status.tone}>{status.label}</dd></div>
          <div className="observed-evidence"><dt>Evidence source</dt><dd title={row.source}>{sources[row.source] ?? row.source}</dd></div>
        </dl>
        <p className="muted">Published workload-level evidence. Individual runs are not available in this export.</p>
    </details>
  </section>
}

export function useB1Selection() {
  const [format, setFormat] = useState<Format>('ALL')
  const [reviewOnly, setReviewOnly] = useState(false)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const rows = b1Rows.filter(row => (format === 'ALL' || row.scenario === format) && (!reviewOnly || row.status !== 'CONFIRMED'))
  function download() {
    exportResearch('b1-results-' + format.toLowerCase() + '.json', {
      ...b1, selection: { inputKind: format, ...(reviewOnly ? { reviewOnly: true } : {}), confirmed: rows.filter(row => row.status === 'CONFIRMED').length, workloads: rows.length }, rows,
    })
  }
  return { format, setFormat, reviewOnly, setReviewOnly, expandedKey, setExpandedKey, rows, download }
}

export function B1Results({ format, setFormat, reviewOnly, setReviewOnly, expandedKey, setExpandedKey, rows }: ReturnType<typeof useB1Selection>) {
  const reviewCount = b1.workloads - b1.confirmed
  return <section className="observed-section observed-b1" aria-labelledby="b1-heading">
    <h2 id="b1-heading" className="observed-sr">Final B1 result</h2>
    <div className="observed-summary">
      <div className="observed-ring" role="img" aria-label={`${b1.confirmed} of ${b1.workloads} workloads confirmed`}>
        <svg viewBox="0 0 80 80" aria-hidden="true">
          {[...b1.rows].sort((a,b) => Number(b.status === 'CONFIRMED')-Number(a.status === 'CONFIRMED')).map((row, i) => <circle key={rowKey(row)} cx="40" cy="40" r="34" fill="none" stroke={row.status === 'CONFIRMED' ? 'var(--success)' : row.status === 'COST_UNCONFIRMED' ? 'var(--warning)' : 'var(--danger)'} strokeWidth="6" pathLength="360" strokeDasharray={`${360 / b1.workloads - 9} ${360 - (360 / b1.workloads - 9)}`} strokeLinecap="round" transform={`rotate(${i * 360 / b1.workloads - 85.5} 40 40)`} />)}
        </svg><span aria-hidden="true"><b>{b1.confirmed}</b>/{b1.workloads}</span>
      </div>
      <div className="observed-summary-copy">
        <div className="observed-summary-title"><strong>Workloads confirmed<span className="observed-sr"> (all formats)</span></strong>
        <span className={`observed-badge ${b1.passed ? 'success' : 'warning'}`}>{b1.passed && <Check size={14} aria-hidden="true" />}{b1.passed ? 'Target met' : 'Target not met'}</span></div>
      </div>
      <p className="muted observed-summary-caption">At least {b1.required} of {b1.workloads} must meet both limits of {b1.threshold.toFixed(2)}×.</p>
      <Button className="observed-review-toggle" variant="outlined" aria-pressed={reviewOnly} endIcon={<ChevronRight size={17} aria-hidden="true" />} onClick={() => {setReviewOnly(current => !current); setFormat('ALL'); setExpandedKey(null)}}>{reviewOnly ? 'Show all' : `Review ${reviewCount}`}</Button>
    </div>
    <div className="observed-section-tools"><h2>Auto balanced <span className="muted">vs. fixed modes</span></h2>
      <div className="observed-segment" role="group" aria-label="Filter B1 by format">{formats.map(([value,label]) => <Button key={value} aria-pressed={format === value} onClick={() => {setFormat(value); setReviewOnly(false); setExpandedKey(null)}}>{label}</Button>)}</div>
    </div>
    <table className="observed-table observed-b1-table" role="table" aria-label="Final full-cost B1 by workload">
      <thead><tr><th scope="col">Format</th><th scope="col">Workload</th><th scope="col">Time ratio</th><th scope="col">Cost ratio (upper)</th><th scope="col">Result</th><th scope="col"><span className="observed-sr">Review</span></th></tr></thead>
      <tbody>{rows.map(row => {
        const key = rowKey(row), expanded = expandedKey === key
        const status = statuses[row.status] ?? { label: row.status, tone: '' }
        const FormatIcon = row.scenario === 'CSV' ? FileSpreadsheet : ImageIcon
        const ResultIcon = row.status === 'CONFIRMED' ? CheckCircle2 : row.status === 'TIME_FAILED' ? CircleX : Clock3
        return <Fragment key={key}>
          <tr className={`observed-workload-row observed-review-row${expanded ? ' expanded' : ''}`} role="row"
            onClick={() => setExpandedKey(expanded ? null : key)}>
            <td role="cell" className="observed-format-cell"><span className={`observed-format ${row.scenario.toLowerCase()}`}><FormatIcon size={16} aria-hidden="true" />{row.scenario === 'IMAGE' ? 'Image' : row.scenario}</span></td>
            <th scope="row" role="rowheader" className="observed-workload-cell">{displayWorkload(workload(row))}</th>
            <td role="cell" data-label="Time"><Ratio value={row.timeRatio} /></td>
            <td role="cell" data-label="Cost (upper)"><Ratio value={row.costRatioUpper} /></td>
            <td role="cell" className="observed-row-status"><span className={`observed-result ${status.tone}`}><ResultIcon size={16} aria-hidden="true" />{status.label}</span></td>
            <td role="cell" className="observed-row-action"><IconButton aria-label={`Review ${row.scenario} ${displayWorkload(workload(row))}`} aria-expanded={expanded} aria-controls={expanded ? `b1-detail-${key}` : undefined} onClick={event => {event.stopPropagation(); setExpandedKey(expanded ? null : key)}}>{expanded ? <ChevronDown size={20} aria-hidden="true" /> : <ChevronRight size={20} aria-hidden="true" />}</IconButton></td>
          </tr>
          {expanded && <tr className="observed-detail-row"><td colSpan={6}><B1Review row={row} /></td></tr>}
        </Fragment>
      })}</tbody>
    </table>
    <p className="muted observed-note">Published B1 full-cost result · status taken from the verified export and unrounded values, not the historical cost model.</p>
  </section>
}
