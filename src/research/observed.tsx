import { PageHeader } from '../shared/ui'
import { B1Results } from './B1Results'
import { HistoricalResearch } from './HistoricalResearch'
import './observed.css'

export default function ObservedResearch() {
  return <section className="page observed-research">
    <PageHeader>
      <div>
        <h1>Research comparison</h1>
        <p className="muted">Published measurements · CSV and IMAGE</p>
      </div>
      <span className="observed-badge">Static research export</span>
    </PageHeader>
    <B1Results />
    <HistoricalResearch />
  </section>
}
