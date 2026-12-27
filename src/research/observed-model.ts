export const modes = [
  ['WORKER_ONLY', 'Worker only'],
  ['LAMBDA_ONLY', 'Lambda only'],
  ['FARGATE_ONLY', 'Fargate only'],
  ['AUTO_BALANCED', 'Auto balanced'],
  ['AUTO_FASTEST', 'Auto fastest'],
  ['AUTO_CHEAPEST', 'Auto cheapest'],
] as const

export interface ObservedRow {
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

export const workload = (row: Pick<ObservedRow, 'volume' | 'arrival'>) => `${row.volume} / ${row.arrival}`
export const displayWorkload = (value: string) => value.toLowerCase().replace(/\b\w/g, char => char.toUpperCase())
export const displayPhase = (phase: string) => phase === 'CALIBRATION' ? 'Calibration' : 'Evaluation'
export const metric = (value: number | string | null, samples: number) => value === null || samples === 0 ? 'No data' : String(value)

export function exportResearch(filename: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
