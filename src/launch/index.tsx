import { Feedback, PageHeader, Panel } from '../shared/ui';
import { useLaunchController, type LaunchOptions } from './hooks/useLaunchController';
import { ErrorMessage } from './components/ErrorMessage';
import { SavedWorkflowPanel } from './components/SavedWorkflowPanel';
import { InputPanel } from './components/InputPanel';
import { RunSettingsPanel } from './components/RunSettingsPanel';
import './launch.css';

export function Launch(props: LaunchOptions) {
  return <LaunchScreen key={`${props.workflowId}/${props.versionId}`} {...props} />;
}

function LaunchScreen(props: LaunchOptions) {
  const { workflowId, navigate, capabilities } = props;
  const { workflow, retryWorkflow, upload, chooseFile, transfer, stopWaiting, isRunInFlight,
    readyFile, forecast, forecastResult, currentForecast, alternative, refreshForecast,
    priority, setPriority, locked, canRun, confirmRun, notice, run, launch } = useLaunchController(props);

  return (
    <section className="page launch-page" aria-label="Prepare a new run">
      <PageHeader className="launch-header">
        <div>
          <button type="button" className="launch-link launch-breadcrumb" onClick={() => navigate('/workflows')}>Workflows</button>
          <h1>Prepare a new run</h1>
          <p className="muted">Reuse a saved workflow with a new input file.</p>
        </div>
        {workflow.kind === 'loaded' && (
          <button type="button" className="launch-button" disabled={locked}
            onClick={() => navigate(`/workflows/${encodeURIComponent(workflowId)}/edit`)}>Edit workflow</button>
        )}
      </PageHeader>
      {workflow.kind === 'loading' && <Feedback className="panel launch-panel" kind="status">Opening saved workflow…</Feedback>}
      {workflow.kind === 'failed' && (
        <Panel className="launch-panel">
          <ErrorMessage problem={workflow.problem} />
          <button type="button" className="launch-button" onClick={retryWorkflow}>Retry</button>
        </Panel>
      )}
      {workflow.kind === 'loaded' && (
        <div className="launch-grid">
          <div className="launch-inputs">
            <SavedWorkflowPanel workflow={workflow} />
            <InputPanel inputKind={workflow.inputKind}
              {...{ capabilities, upload, readyFile, locked, isRunInFlight, chooseFile, stopWaiting, transfer }} />
          </div>
          <RunSettingsPanel version={workflow.version.version}
            {...{ priority, setPriority, currentForecast, locked, canRun, confirmRun,
              readyFile, forecast, forecastResult, alternative, refreshForecast, notice, run, launch }} />
        </div>
      )}
    </section>
  );
}
