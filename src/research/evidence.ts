import published from '../../fixtures/research-b1-full-cost.json'
import configurations from '../../fixtures/research-b1-configuration.json'
import type { ObservedRow } from './observed-model'

const byWorkload: Readonly<Record<string, (typeof configurations)[keyof typeof configurations] | undefined>> = configurations
export const b1Rows = published.rows.map(row => {
  const key = [row.scenario, row.volume, row.arrival].join('-')
  const config = byWorkload[key]
  if (!config) throw new Error('Missing published B1 configuration: ' + key)
  return { ...row, configuration: {
    ...config, source: 'B1_8.csv',
    timeComparison: 'Balanced median / fastest fixed median',
    costComparison: 'Balanced full-cost upper bound / lowest fixed lower bound',
    threshold: published.threshold,
  } }
})

type HistoricalDataset = { scenario: string; source: string; costModelVersion: number; accountingScope: string }
export function historicalConfiguration(dataset: HistoricalDataset, row: ObservedRow) {
  const evaluation = row.split === 'EVALUATION'
  const csv = dataset.scenario === 'CSV', small = row.volume === 'SMALL'
  return {
    scenario: dataset.scenario, phase: row.split, mode: row.mode,
    volume: row.volume, arrival: row.arrival, observationsPerMode: row.trials,
    seriesDate: evaluation ? (csv ? '2026-12-15' : '2026-12-21') : null,
    policyVersion: evaluation ? (csv ? 3 : 6) : null,
    inputSize: evaluation ? (csv ? (small ? '1,000 rows' : '100,000 rows') : (small ? '1,600 × 1,200 px' : '4,800 × 3,600 px')) : null,
    scheduling: evaluation ? (row.arrival === 'ISOLATED' ? '5 single runs' : '5 groups of 3 runs') : null,
    timeStatistic: 'Median end-to-end time (ms)', costStatistic: 'Mean modeled cost per run (USD)',
    costModelVersion: dataset.costModelVersion, accountingScope: dataset.accountingScope, source: dataset.source,
  }
}
