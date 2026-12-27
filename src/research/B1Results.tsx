import { Button, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { Panel, AdaptivePanel } from '../shared/ui'
import b1 from '../../fixtures/research-b1-full-cost.json'
import { displayWorkload, exportResearch, workload } from './observed-model'

type B1Row = typeof b1.rows[number]
const statuses: Record<string, { label: string; tone: string }> = {
  CONFIRMED: { label: 'Confirmed', tone: 'success' },
  COST_UNCONFIRMED: { label: 'Cost unconfirmed', tone: 'warning' },
  TIME_FAILED: { label: 'Time threshold missed', tone: 'danger' },
}
const sources: Record<string, string> = {
  FINAL_CONTROL_2026_12_24: 'Final control · 24 Dec 2026',
  SMALL_CSV_SPACED_LIVE: 'Small CSV spaced live series',
  GROUPED_IMAGE_LIVE_SPACE: 'Grouped IMAGE live series',
  LOCAL_ARCHIVE_AUDIT: 'Local archive audit',
}

function Ratio({ value }: { value: number | null }) {
  return value == null
    ? <span className="muted">Not confirmed</span>
    : <span className="observed-number" title={`Unrounded ratio: ${value}`}>{value.toFixed(4)}×</span>
}

function B1Review({ row, anchor, onClose }: { row: B1Row; anchor: HTMLElement; onClose: () => void }) {
  const status = statuses[row.status] ?? { label: row.status, tone: '' }
  return <AdaptivePanel open anchor={anchor} onClose={onClose} maxWidth="sm" labelledBy="b1-review-title">
    <DialogTitle id="b1-review-title">{row.scenario} · {displayWorkload(workload(row))}</DialogTitle>
    <DialogContent>
      <dl className="observed-review-facts">
        <dt>Result</dt><dd className={status.tone}>{status.label}</dd>
        <dt>Time ratio (unrounded)</dt><dd>{row.timeRatio ?? 'Not confirmed'}</dd>
        <dt>Cost ratio, upper estimate (unrounded)</dt><dd>{row.costRatioUpper ?? 'Not confirmed'}</dd>
        <dt>Threshold</dt><dd>≤ {b1.threshold}× for both ratios</dd>
        <dt>Evidence source</dt><dd>{sources[row.source] ?? row.source}</dd>
      </dl>
      <p className="muted">Published workload-level evidence. Individual runs are not available in this export.</p>
    </DialogContent>
    <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
  </AdaptivePanel>
}

export function B1Results() {
  const [format, setFormat] = useState('ALL')
  const [review, setReview] = useState<{ row: B1Row; anchor: HTMLElement } | null>(null)
  const rows = b1.rows.filter(row => format === 'ALL' || row.scenario === format)
  function download() {
    exportResearch('b1-results-' + format.toLowerCase() + '.json', {
      ...b1, selection: { inputKind: format, confirmed: rows.filter(row => row.status === 'CONFIRMED').length, workloads: rows.length }, rows,
    })
  }
  return <Panel as="section" className="observed-section" aria-labelledby="b1-heading">
    <div className="observed-section-header">
      <div>
        <p className="observed-eyebrow">Full-cost evaluation</p>
        <h2 id="b1-heading">Final B1 result</h2>
      </div>
      <span className={`observed-badge ${b1.passed ? 'success' : 'warning'}`}>{b1.passed ? 'Target met' : 'Target not met'}</span>
    </div>
    <div className="observed-summary">
      <div><strong>{b1.confirmed} / {b1.workloads}</strong><span>Confirmed workloads (all formats)</span></div>
      <div><strong>{b1.required} / {b1.workloads}</strong><span>Required to pass</span></div>
      <div><strong>≤ {b1.threshold.toFixed(2)}×</strong><span>Both time and cost ratios</span></div>
    </div>
    <div className="observed-section-tools">
      <label>Filter B1 by format <select value={format} onChange={event => setFormat(event.target.value)}>
        <option value="ALL">All formats</option><option value="CSV">CSV</option><option value="IMAGE">IMAGE</option>
      </select></label>
      <Button variant="outlined" onClick={download} startIcon={<Download size={17} aria-hidden="true" />}>Export B1 results</Button>
    </div>
    <details className="observed-methodology"><summary>Methodology</summary>
      <p>Compares Auto balanced with the best fixed-mode runtime and with the lowest fixed-mode lower cost estimate. The cost ratio is the upper estimate under the full BA accounting rules.</p>
      <p className="muted">Full accounting includes compute, paid Worker idle, network, monitoring and storage. Three final control windows used Lambda without a persistent Worker replica.</p>
    </details>
    <div className="observed-table-scroll" tabIndex={0} role="region" aria-label="Scrollable final B1 workload table">
      <table className="observed-table observed-adaptive-table" role="table" aria-label="Final full-cost B1 by workload">
        <thead role="rowgroup"><tr role="row">
          <th scope="col">Input kind</th><th scope="col">Workload</th><th scope="col">Time ratio</th>
          <th scope="col">Cost ratio (upper)</th><th scope="col">Result</th><th scope="col">Evidence source</th><th scope="col">Review</th>
        </tr></thead>
        <tbody role="rowgroup">{rows.map(row => {
          const status = statuses[row.status] ?? { label: row.status, tone: '' }
          return <tr role="row" key={`${row.scenario}-${workload(row)}`}>
            <th scope="row" role="rowheader">{row.scenario}</th>
            <td role="cell" data-label="Workload">{displayWorkload(workload(row))}</td>
            <td role="cell" data-label="Time ratio"><Ratio value={row.timeRatio} /></td>
            <td role="cell" data-label="Cost ratio (upper)"><Ratio value={row.costRatioUpper} /></td>
            <td role="cell" data-label="Result"><span className={`observed-badge ${status.tone}`}>{status.label}</span></td>
            <td role="cell" data-label="Evidence source" title={row.source}>{sources[row.source] ?? row.source}</td>
            <td role="cell" data-label="Review"><Button size="small" onClick={event => setReview({row, anchor: event.currentTarget})} aria-label={`Review ${row.scenario} ${displayWorkload(workload(row))}`}>Review</Button></td>
          </tr>
        })}</tbody>
      </table>
    </div>
    <p className="muted observed-note">Published B1 full-cost result · status taken from the verified export and unrounded values, not the historical cost model.</p>
    {review && <B1Review row={review.row} anchor={review.anchor} onClose={() => setReview(null)} />}
  </Panel>
}
