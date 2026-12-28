import { Feedback, PageHeader, Panel, StructuralSkeleton, EmptyState } from '../shared/ui';
import { useEffect, useRef, useState } from 'react'
import Button from '@mui/material/Button'
import scenarios from '../../fixtures/ui-scenarios.json'
import observed from '../../fixtures/be11-csv-observed.json'
import type { RunMeasurements } from '../contracts/runs'
import './research.css'

const modes = [
  ['WORKER_ONLY', 'Worker only'],
  ['LAMBDA_ONLY', 'Lambda only'],
  ['FARGATE_ONLY', 'Fargate only'],
  ['AUTO_BALANCED', 'Auto balanced'],
  ['AUTO_FASTEST', 'Auto fastest'],
  ['AUTO_CHEAPEST', 'Auto cheapest'],
]

const synthetic = scenarios.scenarios.find(item => item.id === 'research-six-modes')?.response?.groups?.[0]
const example = scenarios.scenarios.find(item => item.id === 'research-condition-trials')?.response
const phases = ['EVALUATION', 'CALIBRATION']
const phaseLabel = (phase: string) => phase === 'EVALUATION' ? 'Evaluation' : 'Calibration'
const groupKey = (row: typeof observed.rows[number]) => row.input_volume + ' / ' + row.arrival_pattern

interface ComparisonRow {
  mode: string
  trials_total: number
  verified_correct: number
  failed: number
  unfinished: number
  median_correct_ms: number | null
  time_sample_count: number
  mean_correct_cost: string | null
  cost_sample_count: number
  availability_reason?: string | null
  condition_id?: string | null
}

function measured(value: number | string | null, samples: number) {
  return value === null || samples === 0 ? 'No data' : value
}

type Trial = NonNullable<NonNullable<typeof example>['trials']>[number]

function TrialCost({ measurements }: {
  measurements: Pick<RunMeasurements, 'modeled_cost' | 'cost_model' | 'unavailable_reason'> | null
}) {
  return <>
    {measurements?.modeled_cost ?? 'No data'}
    {measurements?.cost_model && ' ' + measurements.cost_model.currency}
    {measurements?.unavailable_reason && <span className="muted run-table-note">{measurements.unavailable_reason}</span>}
  </>
}

function SyntheticTrials({ close }: { close: () => void }) {
  const [scenario] = useState(() => new URLSearchParams(window.location.search).get('researchScenario'))
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading')
  const [selected, setSelected] = useState<Trial | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const trials = scenario === 'empty' ? [] : example?.trials ?? []

  useEffect(() => {
    // Keep mock loading and faults reproducible without issuing a Research API request.
    const timer = window.setTimeout(() => setStatus(scenario === 'error' && attempt === 0 ? 'error' : 'ready'), 350)
    return () => window.clearTimeout(timer)
  }, [attempt, scenario])

  useEffect(() => {
    const target = !selected && trigger.current?.isConnected ? trigger.current : heading.current
    target?.focus()
  }, [selected])

  return <Panel as="section" id="research-synthetic-trials" className="research-trials" aria-labelledby="research-trials-heading"
    onKeyDown={event => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (selected) setSelected(null)
      else close()
    }}>
    <h2 id="research-trials-heading" ref={heading} tabIndex={-1}>
      {selected ? `Synthetic demo run ${selected.trial}` : 'Synthetic Auto balanced trials'}
    </h2>
    {selected && <>
      <Button size="small" onClick={() => setSelected(null)}>Back to trials</Button>
      <dl className="research-trial-fields">
        <dt>Demo run ID</dt><dd>{selected.run_id}</dd>
        <dt>Outcome</dt><dd>{selected.status}</dd>
        <dt>Correctness</dt><dd>{selected.correctness ?? 'No data'}</dd>
        <dt>Time (ms)</dt><dd>{selected.measurements?.end_to_end_ms ?? 'No data'}</dd>
        <dt>Modeled cost</dt><dd><TrialCost measurements={selected.measurements} /></dd>
      </dl>
      {selected.verification?.note && <p className="muted">{selected.verification.note}</p>}
    </>}
    <div hidden={!!selected}>
      {status === 'loading' && <StructuralSkeleton label="Loading synthetic trials…" variant="list" rows={3} />}
      {status === 'error' && <>
        <Feedback kind="alert">Could not load synthetic trials.</Feedback>
        <Button size="small" onClick={() => {
          setStatus('loading')
          setAttempt(attempt + 1)
          heading.current?.focus()
        }}>Retry</Button>
      </>}
      {status === 'ready' && (trials.length === 0 ? <EmptyState title="No synthetic trials for this condition." /> :
        <div className="research-table research-trial-table">
          <table className="run-table" aria-label="Synthetic Auto balanced trials">
            <thead><tr>
              <th scope="col">Trial</th><th scope="col">Outcome</th><th scope="col">Correctness</th>
              <th scope="col">Time (ms)</th><th scope="col">Modeled cost</th><th scope="col">Details</th>
            </tr></thead>
            <tbody>{trials.map(trial => <tr key={trial.trial}>
              <th scope="row">{trial.trial}</th><td>{trial.status}</td><td>{trial.correctness ?? 'No data'}</td>
              <td>{trial.measurements?.end_to_end_ms ?? 'No data'}</td><td><TrialCost measurements={trial.measurements} /></td>
              <td><Button size="small" onClick={event => {
                trigger.current = event.currentTarget
                setSelected(trial)
              }}>Open demo run {trial.trial}</Button></td>
            </tr>)}</tbody>
          </table>
        </div>)}
      <Button size="small" onClick={close}>Close trials</Button>
    </div>
  </Panel>
}

export default function Research() {
  const [source, setSource] = useState('synthetic')
  const [phase, setPhase] = useState('EVALUATION')
  const [group, setGroup] = useState('')
  const [showDetails, setShowDetails] = useState(false)
  const detailsButton = useRef<HTMLButtonElement>(null)
  const exported = source === 'export'
  const phaseRows = observed.rows.filter(row => row.dataset_split === phase)
  const groups = [...new Set(phaseRows.map(groupKey))]
  const selectedGroup = group || groups[0]
  const rows: ComparisonRow[] = exported
    ? phaseRows.filter(row => groupKey(row) === selectedGroup)
    : synthetic?.rows ?? []
  const currency = exported ? observed.currency : synthetic?.comparison_group.currency

  return <section className="page research-page">
    <PageHeader>
      <div>
        <h1>Research comparison</h1>
        <p className="muted">CSV benchmark · local preview</p>
      </div>
      <label>Data source <select value={source} onChange={event => {
        setSource(event.currentTarget.value)
        setShowDetails(false)
      }}>
        <option value="synthetic">Synthetic examples</option>
        <option value="export">BE-11 static export</option>
      </select></label>
    </PageHeader>

    {exported ? <Panel as="section" className="research-context" aria-label="Export scope">
      <strong>Observed CSV runs · synthetic tariffs</strong>
      <p className="muted">{observed.protocol_version} · {observed.date} · {observed.region} · Cost model v{observed.cost_model_version}</p>
      <p className="muted">{observed.accounting_scope} Aggregate export. Trial details are unavailable.</p>
      <div className="toolbar">
        <label>Phase <select value={phase} onChange={event => {
          setPhase(event.currentTarget.value)
          setGroup('')
        }}>{phases.map(item => <option key={item} value={item}>{phaseLabel(item)}</option>)}</select></label>
        <label>Workload <select value={selectedGroup} onChange={event => setGroup(event.currentTarget.value)}>
          {groups.map(key => <option key={key}>{key}</option>)}
        </select></label>
      </div>
      <p>{phaseLabel(phase)} · {phaseRows.length} conditions · {phaseRows.reduce((total, row) => total + row.trials_total, 0)} runs</p>
    </Panel> : <Panel as="section" className="research-context" aria-label="Synthetic scope">
      <strong>Synthetic examples · illustrative values</strong>
      {synthetic && <p className="muted">{synthetic.comparison_group.protocol_version} · {phaseLabel(synthetic.comparison_group.dataset_split)} · {synthetic.comparison_group.input_volume} / {synthetic.comparison_group.arrival_pattern}</p>}
    </Panel>}

    <Panel className="research-table">
      <p className="research-scroll-hint" aria-hidden="true">Swipe horizontally to compare all measures →</p>
      <div className="research-mode-cards" aria-label="Comparison by execution mode">
        {modes.map(([mode, label]) => {
          const row = rows.find(item => item.mode === mode)
          const canInspect = !exported && !!row?.condition_id && row.condition_id === example?.condition?.id
          return <article className="research-mode-card" key={mode}>
            <h2>{label}</h2>
            {row ? <>
              {row.availability_reason && <p className="muted">{row.availability_reason}</p>}
              <dl>
                <div><dt>Median time</dt><dd>{measured(row.median_correct_ms, row.time_sample_count)} ms <small>(n={row.time_sample_count})</small></dd></div>
                <div><dt>Mean modeled cost{currency ? ` (${currency})` : ''}</dt><dd>{measured(row.mean_correct_cost, row.cost_sample_count)} <small>(n={row.cost_sample_count})</small></dd></div>
                <div><dt>Runs</dt><dd>{row.trials_total}</dd></div>
                <div><dt>Verified correct</dt><dd>{row.verified_correct}</dd></div>
                <div><dt>Failed / unfinished</dt><dd>{row.failed} / {row.unfinished}</dd></div>
              </dl>
              {canInspect && <Button size="small" aria-expanded={showDetails}
                aria-controls={showDetails ? 'research-synthetic-trials' : undefined}
                onClick={() => setShowDetails(open => !open)}>Trial details</Button>}
            </> : <p>No records in this group</p>}
          </article>
        })}
      </div>
      <table className="run-table" aria-label="Comparison by execution mode">
        <thead><tr>
          <th scope="col">Mode</th><th scope="col">Runs</th><th scope="col">Verified correct</th>
          <th scope="col">Failed / unfinished</th><th scope="col">Median time (ms)</th><th scope="col">Time n</th>
          <th scope="col">Mean modeled cost{currency ? ' (' + currency + ')' : ''}</th><th scope="col">Cost n</th>
        </tr></thead>
        <tbody>{modes.map(([mode, label]) => {
          const row = rows.find(item => item.mode === mode)
          const canInspect = !exported && !!row?.condition_id && row.condition_id === example?.condition?.id
          return <tr key={mode}>
            <th scope="row">{label}
              {row?.availability_reason && <span className="muted run-table-note">{row.availability_reason}</span>}
              {canInspect && <Button ref={detailsButton} size="small" aria-expanded={showDetails}
                aria-controls={showDetails ? 'research-synthetic-trials' : undefined}
                onClick={() => setShowDetails(open => !open)}>Trial details</Button>}
            </th>
            {row ? <>
              <td>{row.trials_total}</td><td>{row.verified_correct}</td><td>{row.failed} / {row.unfinished}</td>
              <td>{measured(row.median_correct_ms, row.time_sample_count)}</td><td>{row.time_sample_count}</td>
              <td>{measured(row.mean_correct_cost, row.cost_sample_count)}</td><td>{row.cost_sample_count}</td>
            </> : <td colSpan={7}>No records in this group</td>}
          </tr>
        })}</tbody>
      </table>
    </Panel>

    {!exported && showDetails && <SyntheticTrials close={() => {
      setShowDetails(false)
      detailsButton.current?.focus()
    }} />}
  </section>
}
