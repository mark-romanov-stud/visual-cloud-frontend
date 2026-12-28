import { Button, IconButton } from '@mui/material'
import { BookOpen, Download } from 'lucide-react'
import { useState } from 'react'
import { PageHeader } from '../shared/ui'
import { B1Results, useB1Selection } from './B1Results'
import { HistoricalResearch, useHistoricalSelection } from './HistoricalResearch'
import './observed.css'

export default function ObservedResearch() {
  const [active, setActive] = useState<'b1' | 'history'>('b1')
  const [method, setMethod] = useState(false)
  const b1 = useB1Selection()
  const historical = useHistoricalSelection()
  const isB1 = active === 'b1'
  return <section className="page observed-research">
    <PageHeader className="observed-page-header">
      <h1>Research</h1>
      <div className="observed-header-actions">
        <Button className="observed-method-toggle" variant="outlined" startIcon={<BookOpen size={16} aria-hidden="true" />} aria-expanded={method} aria-controls="research-methodology" onClick={() => setMethod(open => !open)}>Methodology</Button>
        <IconButton className="observed-download" aria-label={isB1 ? 'Export B1 results' : 'Export comparison'} title="Download visible results (JSON)" onClick={isB1 ? b1.download : historical.download}>
          <Download size={20} aria-hidden="true" />
        </IconButton>
      </div>
    </PageHeader>
    <div className="observed-tabs" role="group" aria-label="Research dataset">
      <Button disableRipple aria-pressed={isB1} onClick={() => setActive('b1')}>B1 results</Button>
      <Button disableRipple aria-pressed={!isB1} onClick={() => setActive('history')}>Historical model</Button>
    </div>
    <section hidden={!method} id="research-methodology" className="observed-methodology" aria-label="Methodology">
      {isB1 ? <>
        <p>Compares Auto balanced with the best fixed-mode runtime and with the lowest fixed-mode lower cost estimate. The cost ratio is the upper estimate under the full BA accounting rules.</p>
        <p className="muted">Full accounting includes compute, paid Worker idle, network, monitoring and storage. Three final control windows used Lambda without a persistent Worker replica.</p>
      </> : <p>Published aggregate historical measurements use limited accounting. Calibration and evaluation use separate samples. Do not combine costs with the full-cost B1 result.</p>}
    </section>
    {isB1 ? <B1Results {...b1} /> : <HistoricalResearch {...historical} />}
  </section>
}
