import { IconButton } from '@mui/material'
import { ChevronDown, ChevronRight, Timer, CircleDollarSign } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Feedback, EmptyState } from '../shared/ui'
import { FieldSelect } from '../shared/ui/FieldSelect'
import observed from '../../fixtures/research-observed.json'
import { historicalConfiguration } from './evidence'
import { modes, workload, displayWorkload, displayPhase, metric, exportResearch, type ObservedRow } from './observed-model'

function bestMeasured(rows: ObservedRow[], kind: 'time' | 'cost') {
  const values = rows.map(row => ({ row, raw: kind === 'time' ? metric(row.medianEndToEndMs, row.timeSampleCount) : metric(row.meanModeledCostUsd, row.costSampleCount) }))
    .map(entry => ({ ...entry, value: Number(entry.raw) })).filter(entry => Number.isFinite(entry.value))
    .sort((a, b) => a.value - b.value)
  if (!values.length) return null
  return { ...values[0], labels: values.filter(entry => entry.value === values[0].value).map(entry => modes.find(([mode]) => mode === entry.row.mode)?.[1] ?? entry.row.mode) }
}

function displayMetric(raw: string, kind: 'time' | 'cost') {
  const numeric = Number(raw)
  if (!Number.isFinite(numeric)) return raw
  return kind === 'time' ? `${(numeric / 1000).toFixed(3)} s` : `$${raw}`
}

function MetricBar({ raw, maximum, kind }: { raw: string; maximum: number; kind: 'time' | 'cost' }) {
  const numeric = Number(raw)
  return <div className="observed-meter">
    <span className="observed-chart-track" aria-hidden="true"><span className={`observed-chart-bar ${kind}`} style={{ width: `${Number.isFinite(numeric) && maximum > 0 ? 100 * numeric / maximum : 0}%` }} /></span>
    <span className="observed-number" title={kind === 'time' && Number.isFinite(numeric) ? `${raw} ms` : undefined}>{displayMetric(raw,kind)}</span>
  </div>
}

function HistoricalModeDetail({ row, label, configuration: c }: { row: ObservedRow; label: string; configuration: ReturnType<typeof historicalConfiguration> }) {
  return <section className="observed-inline-detail" id={`historical-detail-${row.mode}`} aria-label={`${label} evidence`}>
    <h3>{label} · Aggregate evidence</h3>
    <dl className="observed-review-facts" aria-label="Historical configuration">
      <div><dt>Observations per mode</dt><dd>{c.observationsPerMode}</dd></div>
      <div><dt>Policy version</dt><dd>{c.policyVersion == null ? 'Not reported' : 'v' + c.policyVersion}</dd></div>
      <div><dt>Series date</dt><dd>{c.seriesDate ?? 'Not reported'}</dd></div>
      <div><dt>Input size</dt><dd>{c.inputSize ?? 'Not reported'}</dd></div>
      <div><dt>Arrival schedule</dt><dd>{c.scheduling ?? 'Not reported'}</dd></div>
      <div><dt>Cost model</dt><dd>v{c.costModelVersion}</dd></div>
    </dl>
    <dl className="observed-review-facts" aria-label="Aggregate metrics">
      <div><dt>Planned</dt><dd>{row.planned}</dd></div>
      <div><dt>Runs</dt><dd>{row.trials}</dd></div>
      <div><dt>Verified correct</dt><dd>{row.verifiedCorrect}</dd></div>
      <div><dt>Failed / unfinished</dt><dd>{row.failed} / {row.unfinished}</dd></div>
      {(row.mismatched !== undefined || row.unverified !== undefined) && <div><dt>Mismatched / unverified</dt><dd>{row.mismatched ?? 'Not reported'} / {row.unverified ?? 'Not reported'}</dd></div>}
      <div><dt>Median time (ms)</dt><dd>{metric(row.medianEndToEndMs, row.timeSampleCount)}</dd></div>
      <div><dt>Time n</dt><dd>{row.timeSampleCount}</dd></div>
      <div><dt>Mean modeled cost (USD)</dt><dd>{metric(row.meanModeledCostUsd, row.costSampleCount)}</dd></div>
      <div><dt>Cost n</dt><dd>{row.costSampleCount}</dd></div>
    </dl>
    <p className="muted">Published aggregate only; individual trials are not available in this export.</p>
  </section>
}

export function useHistoricalSelection() {
  const [scenario, setScenario] = useState(observed.datasets[0].scenario)
  const [phase, setPhase] = useState('EVALUATION')
  const [group, setGroup] = useState('')
  const [includeFargate, setIncludeFargate] = useState(true)
  const [expandedMode, setExpandedMode] = useState<string | null>(null)
  const visibleModes = modes.filter(([code]) => includeFargate || code !== 'FARGATE_ONLY')
  const dataset = observed.datasets.find(entry => entry.scenario === scenario) ?? observed.datasets[0]
  const phaseRows: ObservedRow[] = dataset.rows.filter(row => row.split === phase)
  const groups = [...new Set(phaseRows.map(workload))]
  const selectedGroup = groups.includes(group) ? group : groups[0] ?? ''
  const rows = phaseRows.filter(row => workload(row) === selectedGroup && (includeFargate || row.mode !== 'FARGATE_ONLY'))
    .map(row => ({ ...row, configuration: historicalConfiguration(dataset, row) }))
  function download() {
    exportResearch('historical-' + scenario.toLowerCase() + '-' + phase.toLowerCase() + '.json', {
      schemaVersion: observed.schemaVersion, dataOrigin: observed.dataOrigin, currency: observed.currency, source: dataset.source,
      costModelVersion: dataset.costModelVersion, accountingScope: dataset.accountingScope, selection: { scenario, phase, workload: selectedGroup, includeFargate }, rows,
    })
  }
  return { scenario,setScenario,phase,setPhase,setGroup,includeFargate,setIncludeFargate,expandedMode,setExpandedMode,visibleModes,dataset,phaseRows,groups,selectedGroup,rows,download }
}

export function HistoricalResearch({ scenario,setScenario,phase,setPhase,setGroup,includeFargate,setIncludeFargate,expandedMode,setExpandedMode,visibleModes,dataset,phaseRows,groups,selectedGroup,rows }: ReturnType<typeof useHistoricalSelection>) {
  const fastest = bestMeasured(rows, 'time'), lowest = bestMeasured(rows, 'cost')
  const maxTime = Math.max(0, ...rows.filter(row => row.timeSampleCount > 0).map(row => row.medianEndToEndMs ?? 0))
  const maxCost = Math.max(0, ...rows.filter(row => row.costSampleCount > 0).map(row => Number(row.meanModeledCostUsd ?? 0)))
  return <section className="observed-section observed-historical" aria-labelledby="historical-heading">
    <h2 id="historical-heading" className="observed-sr">Historical cost model</h2>
    <div className="observed-filters" aria-label="Historical comparison filters">
      <div className="observed-filter"><span>Input format</span><FieldSelect label="Input format" value={scenario} options={observed.datasets.map(entry=>({value:entry.scenario,label:entry.scenario === 'IMAGE' ? 'Image' : entry.scenario}))} onChange={value => { setScenario(value); setGroup(''); setExpandedMode(null) }} /></div>
      <div className="observed-filter"><span>Phase</span><FieldSelect label="Phase" value={phase} options={[{value:'EVALUATION',label:'Evaluation'},{value:'CALIBRATION',label:'Calibration'}]} onChange={value => { setPhase(value); setGroup(''); setExpandedMode(null) }} /></div>
      <div className="observed-filter observed-workload-filter"><span>Workload</span><FieldSelect label="Workload" value={selectedGroup} options={groups.map(key=>({value:key,label:displayWorkload(key)}))} onChange={value => { setGroup(value); setExpandedMode(null) }} /></div>
    </div>
    <div className="observed-phase-context">
      <Feedback kind="status" className="observed-phase-summary">
        <span className="observed-sr">{displayPhase(phase)} · </span>{phaseRows.length} conditions · {phaseRows.reduce((total,row) => total + row.verifiedCorrect,0)} of {phaseRows.reduce((total,row) => total + row.trials,0)} runs verified
      </Feedback>
      <span className="observed-badge warning">Limited accounting</span>
    </div>
    {rows.length > 0 && <div className="observed-winners">
      <div><span className="muted observed-winner-label"><Timer size={17} aria-hidden="true" />Fastest median</span><strong title={fastest ? `${fastest.raw} ms` : undefined}>{fastest ? displayMetric(fastest.raw,'time') : 'No data'}</strong><span className="muted">{fastest?.labels.join(', ')}</span></div>
      <div><span className="muted observed-winner-label"><CircleDollarSign size={17} aria-hidden="true" />Lowest mean cost</span><strong>{lowest ? displayMetric(lowest.raw,'cost') : 'No data'}</strong><span className="muted">{lowest?.labels.join(', ')}</span></div>
    </div>}
    <div className="observed-section-tools"><h2>Mode comparison</h2>
      <label className="observed-check"><input type="checkbox" checked={includeFargate} onChange={event => {setIncludeFargate(event.target.checked); if(expandedMode === 'FARGATE_ONLY') setExpandedMode(null)}} />Include Fargate</label>
    </div>
    {rows.length > 0 ? <table className="observed-table observed-mode-table" role="table" aria-label="Historical comparison by execution mode">
      <thead><tr><th scope="col">Mode</th><th scope="col">Median time</th><th scope="col">Mean cost (USD)</th><th scope="col"><span className="observed-sr">Evidence</span></th></tr></thead>
      <tbody>{visibleModes.map(([code,label]) => {
        const row = rows.find(item => item.mode === code), expanded = expandedMode === code
        return <Fragment key={code}><tr className={`observed-mode-row${row ? ' observed-review-row' : ''}${expanded ? ' expanded' : ''}`} role="row"
          onClick={row ? () => setExpandedMode(expanded ? null : code) : undefined}>
          <th scope="row" role="rowheader">{label}</th>
          {row ? <>
            <td role="cell" data-label="Median time"><MetricBar raw={metric(row.medianEndToEndMs,row.timeSampleCount)} maximum={maxTime} kind="time" /></td>
            <td role="cell" data-label="Mean cost (USD)"><MetricBar raw={metric(row.meanModeledCostUsd,row.costSampleCount)} maximum={maxCost} kind="cost" /></td>
            <td role="cell" className="observed-row-action"><IconButton aria-label={`Review ${label} evidence`} aria-expanded={expanded} aria-controls={expanded ? `historical-detail-${code}` : undefined} onClick={event => {event.stopPropagation(); setExpandedMode(expanded ? null : code)}}>{expanded ? <ChevronDown size={20} aria-hidden="true" /> : <ChevronRight size={20} aria-hidden="true" />}</IconButton></td>
          </> : <td role="cell" colSpan={3} className="muted">No records in this workload and phase</td>}
        </tr>{expanded && row && <tr className="observed-detail-row"><td colSpan={4}><HistoricalModeDetail row={row} label={label} configuration={row.configuration} /></td></tr>}</Fragment>
      })}</tbody>
    </table> : <EmptyState title="No aggregate records are available for this selection." />}
    <p className="muted observed-note">Bars use a separate shared scale for each measure. Times are medians, costs are modeled means. The phase total includes all modes; disabling Fargate only changes this comparison and its export. Time and cost sample sizes are reported independently. Missing rows do not represent failed runs or zero cost.</p>
    <div className="observed-provenance">
      <p><strong>{dataset.source}</strong> · Cost model v{dataset.costModelVersion} · Observed end-to-end timings and modeled USD cost.</p>
      <p className="muted">{dataset.accountingScope}</p>
      <p className="muted">Published aggregate export only. Individual trials are not available in this view. The evaluation and calibration phases have separate samples; do not combine this cost model with the full-cost B1 result.</p>
    </div>
  </section>
}
