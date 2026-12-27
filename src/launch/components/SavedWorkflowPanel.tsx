import { Panel, StepChain } from '../../shared/ui';
import { versionSteps, type WorkflowInfo } from '../model';

export function SavedWorkflowPanel({ workflow }: { workflow: Extract<WorkflowInfo, { kind: 'loaded' }> }) {
  return (
    <Panel as="section" className="launch-panel" aria-label="Saved workflow">
      <h2>{workflow.name}</h2>
      <p className="muted">Saved version v{workflow.version.version} · {workflow.version.graph.nodes.length} sequential blocks</p>
      <StepChain steps={versionSteps(workflow.version).map(([id, label]) => ({id, label}))} />
    </Panel>
  );
}
