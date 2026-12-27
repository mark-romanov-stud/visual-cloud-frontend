import { Button } from '@mui/material'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { Feedback, Panel } from '../shared/ui'
import observed from '../../fixtures/research-observed.json'
import { modes, workload, displayWorkload, displayPhase, metric, exportResearch, type ObservedRow } from './observed-model'

function ModeChart({ rows, title, kind, visibleModes }: { rows: ObservedRow[]; title: string; kind: 'time' | 'cost'; visibleModes: readonly (typeof modes[number])[] }) {
  const value = (row: ObservedRow) => kind === 'time'
    ? metric(row.medianEndToEndMs, row.timeSampleCount)
    : metric(row.meanModeledCostUsd, row.costSampleCount)
  const maximum = Math.max(0, ...rows.map(row => Number(value(row))).filter(Number.isFinite))
  const unit = kind === 'time' ? 'ms' : observed.currency
  return <figure className="observed-chart" aria-label={title}>
    <figcaption>{title}</figcaption>
    <ol>{visibleModes.map(([code, label]) => {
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

export function HistoricalResearch() {
  const [scenario, setScenario] = useState(observed.datasets[0].scenario)
  const [phase, setPhase] = useState('EVALUATION')
  const [group, setGroup] = useState('')
  const [includeFargate, setIncludeFargate] = useState(true)
  const visibleModes = modes.filter(([code]) => includeFargate || code !== 'FARGATE_ONLY')
  const dataset = observed.datasets.find(entry => entry.scenario === scenario) ?? observed.datasets[0]
  const phaseRows: ObservedRow[] = dataset.rows.filter(row => row.split === phase)
  const groups = [...new Set(phaseRows.map(workload))]
  const selectedGroup = groups.includes(group) ? group : groups[0] ?? ''
  const rows = phaseRows.filter(row => workload(row) === selectedGroup && (includeFargate || row.mode !== 'FARGATE_ONLY'))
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
    <div className="observed-section-tools">
      <label className="observed-check"><input type="checkbox" checked={includeFargate} onChange={event => setIncludeFargate(event.target.checked)} />Include Fargate</label>
      <Button variant="outlined" startIcon={<Download size={17} aria-hidden="true" />} onClick={() => exportResearch('historical-' + scenario.toLowerCase() + '-' + phase.toLowerCase() + '.json', {
        schemaVersion: observed.schemaVersion, dataOrigin: observed.dataOrigin, currency: observed.currency, source: dataset.source,
        costModelVersion: dataset.costModelVersion, accountingScope: dataset.accountingScope, selection: { scenario, phase, workload: selectedGroup, includeFargate }, rows,
      })}>Export comparison</Button>
    </div>
    <Feedback kind="status" className="observed-phase-summary">
      {displayPhase(phase)} · {phaseRows.length} conditions · {phaseRows.reduce((total, row) => total + row.trials, 0)} runs · {phaseRows.reduce((total, row) => total + row.verifiedCorrect, 0)} verified correct
    </Feedback>
    {rows.length ? <>
      <div className="observed-charts">
        <ModeChart rows={rows} title="Median end-to-end time (ms)" kind="time" visibleModes={visibleModes} />
        <ModeChart rows={rows} title="Mean modeled cost (USD)" kind="cost" visibleModes={visibleModes} />
      </div>
      <div className="observed-table-scroll" tabIndex={0} role="region" aria-label="Scrollable historical mode comparison table">
        <table className="observed-table observed-adaptive-table" role="table" aria-label="Historical comparison by execution mode">
          <thead role="rowgroup"><tr role="row">
            <th scope="col">Mode</th><th scope="col">Planned</th><th scope="col">Runs</th><th scope="col">Verified correct</th>
            <th scope="col">Failed / unfinished</th>{hasExtendedCorrectness && <th scope="col">Mismatched / unverified</th>}
            <th scope="col">Median time (ms)</th><th scope="col">Time n</th><th scope="col">Mean cost (USD)</th><th scope="col">Cost n</th>
          </tr></thead>
          <tbody role="rowgroup">{visibleModes.map(([code, label]) => {
            const row = rows.find(item => item.mode === code)
            return <tr role="row" key={code}>
              <th scope="row" role="rowheader">{label}</th>
              {row ? <>
                <td role="cell" data-label="Planned">{row.planned}</td><td role="cell" data-label="Runs">{row.trials}</td><td role="cell" data-label="Verified correct">{row.verifiedCorrect}</td><td role="cell" data-label="Failed / unfinished">{row.failed} / {row.unfinished}</td>
                {hasExtendedCorrectness && <td role="cell" data-label="Mismatched / unverified">{row.mismatched ?? 'Not reported'} / {row.unverified ?? 'Not reported'}</td>}
                <td role="cell" data-label="Median time (ms)" className="observed-number">{metric(row.medianEndToEndMs, row.timeSampleCount)}</td><td role="cell" data-label="Time n">{row.timeSampleCount}</td>
                <td role="cell" data-label="Mean cost (USD)" className="observed-number">{metric(row.meanModeledCostUsd, row.costSampleCount)}</td><td role="cell" data-label="Cost n">{row.costSampleCount}</td>
              </> : <td role="cell" colSpan={hasExtendedCorrectness ? 9 : 8} className="muted">No records in this workload and phase</td>}
            </tr>
          })}</tbody>
        </table>
      </div>
    </> : <Feedback kind="status">No aggregate records are available for this selection.</Feedback>}
    <p className="muted observed-note">Times are medians, costs are modeled means. The phase total includes all modes; disabling Fargate only changes this comparison and its export. Time and cost sample sizes are reported independently. Missing rows do not represent failed runs or zero cost.</p>
  </Panel>
}
