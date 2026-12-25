import { Feedback, PageHeader, Panel } from '../shared/ui';
import { useState } from 'react'
import observed from '../../fixtures/research-observed.json'
import b1 from '../../fixtures/research-b1-full-cost.json'
import './observed.css'

const modes = [
  ['WORKER_ONLY', 'Worker only'],
  ['LAMBDA_ONLY', 'Lambda only'],
  ['FARGATE_ONLY', 'Fargate only'],
  ['AUTO_BALANCED', 'Auto balanced'],
  ['AUTO_FASTEST', 'Auto fastest'],
  ['AUTO_CHEAPEST', 'Auto cheapest'],
] as const

interface ObservedRow {
  split: string
  volume: string
  arrival: string
  mode: string
  planned: number
  trials: number
  verifiedCorrect: number
  failed: number
  unfinished: number
  mismatched?: number
  unverified?: number
  medianEndToEndMs: number | null
  timeSampleCount: number
  meanModeledCostUsd: string | null
  costSampleCount: number
}

const workload = (row: Pick<ObservedRow, 'volume' | 'arrival'>) => `${row.volume} / ${row.arrival}`
const displayWorkload = (value: string) => value.toLowerCase().replace(/\b\w/g, char => char.toUpperCase())
const displayPhase = (phase: string) => phase === 'CALIBRATION' ? 'Calibration' : 'Evaluation'
const metric = (value: number | string | null, samples: number) => value === null || samples === 0 ? 'No data' : String(value)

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

function FinalB1() {
  return <Panel as="section" className="observed-section" aria-labelledby="b1-heading">
    <div className="observed-section-header">
      <div>
        <p className="observed-eyebrow">Full-cost evaluation</p>
        <h2 id="b1-heading">Final B1 result</h2>
      </div>
      <span className={`observed-badge ${b1.passed ? 'success' : 'warning'}`}>{b1.passed ? 'Target met' : 'Target not met'}</span>
    </div>
    <div className="observed-summary">
      <div><strong>{b1.confirmed} / {b1.workloads}</strong><span>Confirmed workloads</span></div>
      <div><strong>{b1.required} / {b1.workloads}</strong><span>Required to pass</span></div>
      <div><strong>≤ {b1.threshold.toFixed(2)}×</strong><span>Both time and cost ratios</span></div>
    </div>
    <p>Compares Auto balanced with the best fixed-mode runtime and with the lowest fixed-mode lower cost estimate. The cost ratio is the upper estimate under the full BA accounting rules.</p>
    <p className="muted">Full accounting includes compute, paid Worker idle, network, monitoring and storage. Three final control windows used Lambda without a persistent Worker replica.</p>
    <div className="observed-table-scroll" tabIndex={0} role="region" aria-label="Scrollable final B1 workload table">
      <table className="observed-table" aria-label="Final full-cost B1 by workload">
        <thead><tr>
          <th scope="col">Input kind</th><th scope="col">Workload</th><th scope="col">Time ratio</th>
          <th scope="col">Cost ratio (upper)</th><th scope="col">Result</th><th scope="col">Evidence source</th>
        </tr></thead>
        <tbody>{b1.rows.map(row => {
          const status = statuses[row.status] ?? { label: row.status, tone: '' }
          return <tr key={`${row.scenario}-${workload(row)}`}>
            <th scope="row">{row.scenario}</th><td>{displayWorkload(workload(row))}</td>
            <td><Ratio value={row.timeRatio} /></td><td><Ratio value={row.costRatioUpper} /></td>
            <td><span className={`observed-badge ${status.tone}`}>{status.label}</span></td>
            <td title={row.source}>{sources[row.source] ?? row.source}</td>
          </tr>
        })}</tbody>
      </table>
    </div>
    <p className="muted observed-note">Published B1 full-cost result · status taken from the verified export and unrounded values, not the historical cost model.</p>
  </Panel>
}

function ModeChart({ rows, title, kind }: { rows: ObservedRow[]; title: string; kind: 'time' | 'cost' }) {
  const value = (row: ObservedRow) => kind === 'time'
    ? metric(row.medianEndToEndMs, row.timeSampleCount)
    : metric(row.meanModeledCostUsd, row.costSampleCount)
  const maximum = Math.max(0, ...rows.map(row => Number(value(row))).filter(Number.isFinite))
  const unit = kind === 'time' ? 'ms' : observed.currency
  return <figure className="observed-chart" aria-label={title}>
    <figcaption>{title}</figcaption>
    <ol>{modes.map(([code, label]) => {
      const row = rows.find(item => item.mode === code)
      const raw = row ? value(row) : 'No records'
      const numeric = Number(raw)
      const measured = Number.isFinite(numeric)
      return <li key={code}>
        <span className="observed-chart-mode">{label}</span>
        <span className="observed-chart-track" aria-hidden="true"><span className={`observed-chart-bar ${code === 'AUTO_BALANCED' ? 'balanced' : ''}`}
          style={{ width: `${measured && maximum > 0 ? 100 * numeric / maximum : 0}%` }} /></span>
        <span className="observed-number">{raw}{measured ? ` ${unit}` : ''}</span>
      </li>
    })}</ol>
  </figure>
}

function HistoricalResearch() {
  const [scenario, setScenario] = useState(observed.datasets[0].scenario)
  const [phase, setPhase] = useState('EVALUATION')
  const [group, setGroup] = useState('')
  const dataset = observed.datasets.find(entry => entry.scenario === scenario) ?? observed.datasets[0]
  const phaseRows: ObservedRow[] = dataset.rows.filter(row => row.split === phase)
  const groups = [...new Set(phaseRows.map(workload))]
  const selectedGroup = groups.includes(group) ? group : groups[0] ?? ''
  const rows = phaseRows.filter(row => workload(row) === selectedGroup)
  const hasExtendedCorrectness = rows.some(row => row.mismatched !== undefined || row.unverified !== undefined)

  return <Panel as="section" className="observed-section" aria-labelledby="historical-heading">
    <div className="observed-section-header">
      <div>
        <p className="observed-eyebrow">Historical observations</p>
        <h2 id="historical-heading">Historical cost model</h2>
      </div>
      <span className="observed-badge">Limited accounting</span>
    </div>
    <p><strong>{dataset.source}</strong> · Cost model v{dataset.costModelVersion} · Observed end-to-end timings and modeled USD cost.</p>
    <p className="muted">{dataset.accountingScope}</p>
    <p className="muted">Published aggregate export only. Individual trials are not available in this view. The evaluation and calibration phases have separate samples; do not combine this cost model with the full-cost B1 result.</p>
    <div className="observed-filters" aria-label="Historical comparison filters">
      <label>Input kind <select value={scenario} onChange={event => {
        setScenario(event.currentTarget.value)
        setGroup('')
      }}>{observed.datasets.map(entry => <option value={entry.scenario} key={entry.scenario}>{entry.scenario}</option>)}</select></label>
      <label>Phase <select value={phase} onChange={event => {
        setPhase(event.currentTarget.value)
        setGroup('')
      }}>
        <option value="EVALUATION">Evaluation</option><option value="CALIBRATION">Calibration</option>
      </select></label>
      <label>Workload <select value={selectedGroup} onChange={event => setGroup(event.currentTarget.value)}>
        {groups.map(key => <option key={key} value={key}>{displayWorkload(key)}</option>)}
      </select></label>
    </div>
    <Feedback kind="status" className="observed-phase-summary">
      {displayPhase(phase)} · {phaseRows.length} conditions · {phaseRows.reduce((total, row) => total + row.trials, 0)} runs · {phaseRows.reduce((total, row) => total + row.verifiedCorrect, 0)} verified correct
    </Feedback>
    {rows.length ? <>
      <div className="observed-charts">
        <ModeChart rows={rows} title="Median end-to-end time (ms)" kind="time" />
        <ModeChart rows={rows} title="Mean modeled cost (USD)" kind="cost" />
      </div>
      <div className="observed-table-scroll" tabIndex={0} role="region" aria-label="Scrollable historical mode comparison table">
        <table className="observed-table" aria-label="Historical comparison by execution mode">
          <thead><tr>
            <th scope="col">Mode</th><th scope="col">Planned</th><th scope="col">Runs</th><th scope="col">Verified correct</th>
            <th scope="col">Failed / unfinished</th>{hasExtendedCorrectness && <th scope="col">Mismatched / unverified</th>}
            <th scope="col">Median time (ms)</th><th scope="col">Time n</th><th scope="col">Mean cost (USD)</th><th scope="col">Cost n</th>
          </tr></thead>
          <tbody>{modes.map(([code, label]) => {
            const row = rows.find(item => item.mode === code)
            return <tr key={code}>
              <th scope="row">{label}</th>
              {row ? <>
                <td>{row.planned}</td><td>{row.trials}</td><td>{row.verifiedCorrect}</td><td>{row.failed} / {row.unfinished}</td>
                {hasExtendedCorrectness && <td>{row.mismatched ?? 'Not reported'} / {row.unverified ?? 'Not reported'}</td>}
                <td className="observed-number">{metric(row.medianEndToEndMs, row.timeSampleCount)}</td><td>{row.timeSampleCount}</td>
                <td className="observed-number">{metric(row.meanModeledCostUsd, row.costSampleCount)}</td><td>{row.costSampleCount}</td>
              </> : <td colSpan={hasExtendedCorrectness ? 9 : 8} className="muted">No records in this workload and phase</td>}
            </tr>
          })}</tbody>
        </table>
      </div>
    </> : <Feedback kind="status">No aggregate records are available for this selection.</Feedback>}
    <p className="muted observed-note">Times are medians, costs are modeled means. Time and cost sample sizes are reported independently. Missing rows do not represent failed runs or zero cost.</p>
  </Panel>
}

export default function ObservedResearch() {
  return <section className="page observed-research">
    <PageHeader>
      <div>
        <h1>Research comparison</h1>
        <p className="muted">Published measurements · CSV and IMAGE</p>
      </div>
      <span className="observed-badge">Static research export</span>
    </PageHeader>
    <FinalB1 />
    <HistoricalResearch />
  </section>
}
