import { FocusedWorkspaceSlot } from '../app/FocusedWorkspaceSlot';
import { ArrowLeft, Pencil } from 'lucide-react';
import { isMock } from '../api';
import { AdvancedInputPreview } from './advanced-input-preview';
import { Feedback, PageHeader, Panel } from '../shared/ui';
import { useLaunchController, type LaunchOptions } from './hooks/useLaunchController';
import { ErrorMessage } from './components/ErrorMessage';
import { SavedWorkflowPanel } from './components/SavedWorkflowPanel';
import { InputPanel } from './components/InputPanel';
import { RunSettingsPanel } from './components/RunSettingsPanel';
import './launch.css';

export function Launch(props: LaunchOptions) {
  return <LaunchScreen key={`${props.ownerId}/${props.workflowId}/${props.versionId}`} {...props} />;
}

function LaunchScreen(props: LaunchOptions) {
  const { workflowId, navigate, capabilities } = props;
  const { workflow, retryWorkflow, upload, chooseFile, removeFile, transfer, stopWaiting, isRunInFlight,
    readyFile, forecast, forecastResult, currentForecast, alternative, refreshForecast,
    priority, setPriority, locked, canRun, confirmRun, notice, run, launch } = useLaunchController(props);

  return (
    <section className="page launch-page" aria-label="Prepare a new run">
      <PageHeader className="launch-header">
        <h1 className="launch-sr-only">Prepare a new run</h1>
        <button type="button" className="launch-link launch-breadcrumb" disabled={locked}
          onClick={() => navigate('/workflows')}><ArrowLeft size={18} aria-hidden="true" />Workflows</button>
        <div className="launch-route-actions">
        {workflow.kind === 'loaded' && (
          <button type="button" className="launch-button launch-edit" disabled={locked}
            onClick={() => navigate(`/workflows/${encodeURIComponent(workflowId)}/edit`)}>
            <Pencil size={15} aria-hidden="true" /> Edit workflow
          </button>
        )}
          <FocusedWorkspaceSlot />
        </div>
      </PageHeader>
      {workflow.kind === 'loading' && <Feedback className="panel launch-panel" kind="status">Opening saved workflow…</Feedback>}
      {workflow.kind === 'failed' && (
        <Panel className="launch-panel">
          <ErrorMessage problem={workflow.problem} />
          <button type="button" className="launch-button" onClick={retryWorkflow}>Retry</button>
        </Panel>
      )}
      {workflow.kind === 'loaded' && (
        <div className="launch-core">
          <SavedWorkflowPanel workflow={workflow} />
          <InputPanel inputKind={workflow.inputKind}
            {...{ capabilities, upload, readyFile, locked, isRunInFlight, chooseFile, removeFile, stopWaiting, transfer }} />
          <RunSettingsPanel
            {...{ priority, setPriority, currentForecast, locked, canRun, confirmRun,
              readyFile, forecast, forecastResult, alternative, refreshForecast, notice, run, launch }} />
          {isMock && workflow.inputKind === 'CSV' && <AdvancedInputPreview />}
        </div>
      )}
    </section>
  );
}
