import { Feedback, PageHeader, Panel } from '../shared/ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import { Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { imageDescription } from '../contracts/capabilities';
import { api, isMock } from '../api';
import { RunNodeDetails } from './details';
import { isTerminal } from './model';
import { dateLabel, readablePriority, RunStatus, sizeLabel } from './presentation';
import { SavedGraph } from './SavedGraph';
import { RunActivity } from './RunActivity';
import { measureDisplayedRevision } from './measure-render';
import { useRun } from './use-run';
import { RunFreshness } from './RunFreshness';
import './run.css';

type RunViewProps = {
  runId: string;
  navigate: (path: string) => void;
  replayFromStart?: boolean;
};

function RunForId({ runId, navigate, replayFromStart = false }: RunViewProps) {
  const runRead = useRun(runId, replayFromStart);
  const { snapshot, error, correlationId, refresh, refreshing, refreshVersion } = runRead;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(false);
  const trigger = useRef<{ nodeId: string; attribute: string } | null>(null);
  const runPanel = useRef<HTMLDivElement>(null);
  const runHeading = useRef<HTMLHeadingElement>(null);
  const canInspect = selectedId !== null && !!snapshot?.workflow.nodes.some(node => node.id === selectedId);

  useLayoutEffect(() => {
    if (canInspect || !trigger.current) return;
    const { nodeId, attribute } = trigger.current;
    trigger.current = null;
    const panel = runPanel.current;
    const selector = `[${attribute}="${CSS.escape(nodeId)}"]`;
    if (!panel) {
      runHeading.current?.focus();
      return;
    }

    function restore() {
      const button = panel?.querySelector<HTMLElement>(selector);
      if (!button) return false;
      if (document.activeElement !== document.body) return true;
      button.focus();
      return document.activeElement === button;
    }

    if (restore()) return;
    // React Flow may mount the node buttons after the panel has committed.
    const observer = new MutationObserver(() => {
      if (restore()) cleanup();
    });
    observer.observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    const timeout = window.setTimeout(() => {
      if (document.activeElement === document.body) runHeading.current?.focus();
      cleanup();
    }, 500);
    function cleanup() {
      observer.disconnect();
      window.clearTimeout(timeout);
    }
    return cleanup;
  }, [canInspect]);

  useEffect(() => {
    if (!replayFromStart || !snapshot || selectedId || !runPanel.current) return;
    return measureDisplayedRevision(snapshot, runPanel.current);
  }, [snapshot, selectedId, replayFromStart]);

  function openDetails(nodeId: string, from: HTMLElement) {
    const attribute = ['data-run-node', 'data-mobile-run-node', 'data-run-inspect']
      .find(name => from.hasAttribute(name));
    if (attribute) trigger.current = { nodeId, attribute };
    setSelectedId(nodeId);
  }

  function closeDetails() {
    setSelectedId(null);
  }

  async function cancelDemoRun() {
    if (!isMock || !snapshot?.canCancel || cancelling) return;
    setCancelling(true);
    setCancelError(false);
    try {
      await api.request('runs', `/mock/runs/${encodeURIComponent(runId)}/cancel`, () => undefined,
        { method: 'POST' });
      setConfirmCancel(false);
    } catch {
      setCancelError(true);
    } finally {
      setCancelling(false);
    }
  }

  if (!snapshot) return <div className="page run-page">
    <PageHeader className="run-heading">
      <h1 ref={runHeading} tabIndex={-1}>Run status</h1>
      <Button size="small" onClick={() => navigate('/workflows')}>Workflows</Button>
    </PageHeader>
    <Panel as="section" className="run-panel" role={error ? 'alert' : 'status'}>
      <p>{error ?? 'Loading run…'}</p>
      {correlationId && <p>
        <code>{correlationId}</code>
        {navigator.clipboard && <Button size="small" onClick={() => {
          void navigator.clipboard.writeText(correlationId).then(() => setCopied(true)).catch(() => setCopied(false));
        }}>{copied ? 'Copied' : 'Copy reference'}</Button>}
      </p>}
      {error && <Button size="small" variant="outlined" onClick={() => { setCopied(false); refresh(); }}>Retry</Button>}
    </Panel>
  </div>;

  const version = snapshot.workflow.version;
  const refreshMeasurements = isTerminal(snapshot.run.status) ? refresh : undefined;
  if (canInspect) {
    return <RunNodeDetails key={selectedId} snapshot={snapshot} nodeId={selectedId} close={closeDetails}
      refresh={refreshMeasurements} freshness={runRead} refreshVersion={refreshVersion} onArtifactUnavailable={refresh} />;
  }
  const runAgainUrl = `/workflows/${encodeURIComponent(snapshot.workflow.id)}/versions/${encodeURIComponent(version.id)}/launch`;
  const displayStatus = snapshot.run.cancelRequestedAt && ['ACCEPTED', 'RUNNING'].includes(snapshot.run.status)
    ? 'CANCELLING' : snapshot.run.status;
  return <div className="page run-page" ref={runPanel} data-revision={snapshot.revision}>
    <PageHeader className="run-heading">
      <div>
        <p className="run-path">Workflows / {snapshot.workflow.name} / Run</p>
        <h1 ref={runHeading} tabIndex={-1}>{snapshot.workflow.name}</h1>
        <p className="muted">Run {runId.slice(0, 8)} · Exact saved version v{version.version} · {dateLabel(snapshot.run.acceptedAt)}</p>
      </div>
      <div className="run-facts">
        {isMock && snapshot.canCancel && <Button size="small" variant="outlined" onClick={() => {
          setCancelError(false);
          setConfirmCancel(true);
        }}>Cancel run</Button>}
        {refreshMeasurements && <Button size="small" variant="outlined" aria-disabled={refreshing} onClick={() => { if (!refreshing) refreshMeasurements(); }}>Refresh measurements</Button>}
        {snapshot.canRunAgain && <Button size="small" variant="outlined" onClick={() => navigate(runAgainUrl)}>New run</Button>}
      </div>
    </PageHeader>
    <div className="run-facts">
      <Feedback kind="status" as="div" aria-label="Run status"><RunStatus value={displayStatus} /></Feedback>
      <span>{readablePriority(snapshot.run.priority)} priority</span>
      <span title={snapshot.input.name}>{snapshot.input.name} · {sizeLabel(snapshot.input.bytes)}{snapshot.input.image && ` · ${imageDescription(snapshot.input.image)}`}</span>
    </div>
    <RunFreshness state={runRead} observedAt={snapshot.observedAt} />
    <SavedGraph snapshot={snapshot} open={openDetails} />
    <RunActivity snapshot={snapshot} inspect={openDetails} onArtifactUnavailable={refresh} />
    {isMock && <Dialog open={confirmCancel} onClose={() => {
      if (!cancelling) setConfirmCancel(false);
    }} aria-labelledby="cancel-run-title" aria-describedby="cancel-run-description">
      <DialogTitle id="cancel-run-title">Cancel this run?</DialogTitle>
      <DialogContent>
        <p id="cancel-run-description">Cancel the demo run and keep work that has already completed.</p>
        {cancelError && <Feedback kind="alert">Could not request cancellation. Try again.</Feedback>}
      </DialogContent>
      <DialogActions className="run-cancel-actions">
        <Button autoFocus disabled={cancelling} onClick={() => setConfirmCancel(false)}>Keep running</Button>
        <Button color="error" disabled={cancelling || !snapshot.canCancel}
          onClick={() => void cancelDemoRun()}>Confirm cancellation</Button>
      </DialogActions>
    </Dialog>}
  </div>;
}

export function RunView(props: RunViewProps) {
  return <RunForId key={props.runId} {...props} />;
}
