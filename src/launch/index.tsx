import { ArrowLeft, Pencil } from 'lucide-react';
import { isMock } from '../api';
import { AdvancedInputPreview } from './advanced-input-preview';
import { PageHeader, Panel, StructuralSkeleton } from '../shared/ui';
import { useLaunchController, type LaunchOptions } from './hooks/useLaunchController';
import { ErrorMessage } from './components/ErrorMessage';
import { SavedWorkflowPanel } from './components/SavedWorkflowPanel';
import { InputPanel } from './components/InputPanel';
import { RunSettingsPanel } from './components/RunSettingsPanel';
import { useRetryDeadline } from '../shared/recovery/retry-after';
import './launch.css';

export function Launch(props: LaunchOptions) {
  return <LaunchScreen key={`${props.ownerId}/${props.workflowId}/${props.versionId}/${props.capabilities.jsonToCsv}`} {...props} />;
}

function LaunchScreen(props: LaunchOptions) {
  const { workflowId, navigate, capabilities } = props;
  const { workflow, retryWorkflow, upload, chooseFile, removeFile, transfer, stopWaiting, isRunInFlight,
    readyFile, fileExpired, forecast, forecastResult, currentForecast, alternative, refreshForecast,
    priority, setPriority, locked, canRun, confirmRun, notice, run, launch } = useLaunchController(props);
  const workflowRetryBlocked = useRetryDeadline(workflow.kind === 'failed' ? workflow.problem.retryAt : undefined);

  return (
    <section className="page launch-page" aria-label="Prepare a new run">
      <PageHeader className="launch-header">
        <h1 className="launch-sr-only">Prepare a new run</h1>
        <button type="button" className="launch-link launch-breadcrumb"
          onClick={() => navigate('/workflows')}><ArrowLeft size={18} aria-hidden="true" />Workflows</button>
        <div className="launch-route-actions">
        {workflow.kind === 'loaded' && (
          <button type="button" className="launch-button launch-edit" disabled={locked}
            onClick={() => navigate(`/workflows/${encodeURIComponent(workflowId)}/edit`)}>
            <Pencil size={15} aria-hidden="true" /> Edit workflow
          </button>
        )}
        </div>
      </PageHeader>
      {workflow.kind === 'loading' && <div className="launch-core launch-loading">
        <StructuralSkeleton label="Opening saved workflow…" variant="detail" rows={1} />
        <div className="launch-loading-input"><StructuralSkeleton label="Loading input controls…" variant="detail" rows={1} /></div>
        <StructuralSkeleton label="Loading run settings…" variant="list" rows={1} />
      </div>}
      {workflow.kind === 'failed' && (
        <Panel className="launch-panel">
          <ErrorMessage problem={workflow.problem} />
          <button type="button" className="launch-button" disabled={workflowRetryBlocked} onClick={retryWorkflow}>Retry</button>
        </Panel>
      )}
      {workflow.kind === 'loaded' && (
        <div className="launch-core">
          <SavedWorkflowPanel workflow={workflow} />
          <InputPanel inputKind={workflow.inputKind}
            {...{ capabilities, upload, readyFile, fileExpired, locked, isRunInFlight, chooseFile, removeFile, stopWaiting, transfer }} />
          <RunSettingsPanel
            {...{ priority, setPriority, currentForecast, locked, canRun, confirmRun,
              readyFile, forecast, forecastResult, alternative, refreshForecast, notice, run, launch }} />
          {isMock && workflow.inputKind === 'CSV' && <AdvancedInputPreview />}
        </div>
      )}
    </section>
  );
}
