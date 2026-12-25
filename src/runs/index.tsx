import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import { Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import {
  Background, Controls, Handle, Position, ReactFlow, type Node, type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { imageDescription } from '../contracts/capabilities';
import { api, isMock } from '../api';
import { RunArtifacts } from './artifacts';
import { RunNodeDetails } from './details';
import { isTerminal, type RunSnapshot } from './model';
import { costLabel, dateLabel, durationLabel, readablePriority, RunStatus, sizeLabel, statusName } from './presentation';
import { useRun } from './use-run';
import './run.css';

type RunNodeAction = {
  title: string;
  status: string;
  open: (element: HTMLElement) => void;
};

type TileNode = Node<RunNodeAction, 'run'>;

function RunNodeButton({ id, data, mobile = false }: { id: string; data: RunNodeAction; mobile?: boolean }) {
  return <button
    className={`nodrag nopan run-tile run-tile--${data.status.toLowerCase()}`}
    type="button"
    data-run-node={mobile ? undefined : id}
    data-mobile-run-node={mobile ? id : undefined}
    data-node-status={data.status}
    onClick={event => data.open(event.currentTarget)}
    aria-label={`${data.title} · ${statusName(data.status)}`}
  >
    <strong>{data.title}</strong><RunStatus value={data.status} />
  </button>;
}

function RunTile({ id, data }: NodeProps<TileNode>) {
  return <>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <RunNodeButton id={id} data={data} />
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </>;
}

const nodeTypes = { run: RunTile };

function SavedGraph({ snapshot, open }: {
  snapshot: RunSnapshot; open: (nodeId: string, element: HTMLElement) => void;
}) {
  const stateById = new Map(snapshot.states.map(state => [state.nodeId, state]));
  const nodes: TileNode[] = snapshot.workflow.nodes.map(node => ({
    id: node.id, type: 'run',
    position: { x: node.x, y: node.y },
    data: {
      title: node.title,
      status: stateById.get(node.id)?.status ?? 'PENDING',
      open: element => open(node.id, element),
    },
  }));
  const edges = snapshot.workflow.edges.map(edge => ({ id: `${edge.source}/${edge.target}`, ...edge }));

  return <section className="panel run-graph-panel" aria-label="Saved workflow graph">
    <div className="run-graph">
      <ReactFlow<TileNode>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        fitView
        fitViewOptions={{ padding: 0.12, maxZoom: 1 }}
        proOptions={{ hideAttribution: true }}
        forceColorMode="dark"
      >
        <Background gap={18} size={1} color="#303033" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
    <ul className="run-mobile-nodes" aria-label="Block statuses">
      {nodes.map(({ id, data }) => <li key={id}><RunNodeButton id={id} data={data} mobile /></li>)}
    </ul>
    <p className="muted run-graph-caption">
      Saved configuration · v{snapshot.workflow.version.version} · {snapshot.workflow.nodes.length} blocks
    </p>
  </section>;
}

function RunActivity({ snapshot, inspect }: {
  snapshot: RunSnapshot; inspect: (nodeId: string, trigger: HTMLElement) => void;
}) {
  const attention = snapshot.states.find(node => node.status === 'FAILED')
    ?? snapshot.states.find(node => node.status === 'RUNNING')
    ?? snapshot.states.findLast(node => node.status === 'SUCCEEDED');
  const attentionTitle = snapshot.workflow.nodes.find(node => node.id === attention?.nodeId)?.title;
  const explanations = snapshot.states.filter(node => node.status === 'SKIPPED' && node.reason);
  const metrics = snapshot.measurements;

  return <section className="panel run-panel" aria-label="Run activity">
    <h2>Run activity</h2>
    {snapshot.run.failureMessage && <p className="run-warning" role="alert">
      {snapshot.run.failureMessage}{snapshot.run.failureCode && <small> · {snapshot.run.failureCode}</small>}
    </p>}
    {!snapshot.run.failureMessage && snapshot.run.failureCode && <p className="run-warning">{snapshot.run.failureCode}</p>}
    <div className="run-section-title">
      {attention && attentionTitle
        ? <div className="run-activity-line"><strong>{attentionTitle}</strong><RunStatus value={attention.status} /></div>
        : <p className="muted">No block has started.</p>}
      {attention && <Button data-run-inspect={attention.nodeId} size="small" variant="outlined"
        onClick={event => inspect(attention.nodeId, event.currentTarget)}>
        Inspect block
      </Button>}
    </div>
    {attention?.reason && <p className="muted">{attention.reason}</p>}
    {explanations.length > 0 && <ul className="run-reasons">
      {explanations.map(node => <li key={node.nodeId}>
        {snapshot.workflow.nodes.find(item => item.id === node.nodeId)?.title}: {node.reason}
      </li>)}
    </ul>}
    {(metrics || isTerminal(snapshot.run.status)) && <dl className="run-data run-metrics">
      <div><dt>Observed duration</dt><dd>{durationLabel(metrics?.observedMs ?? null)}</dd></div>
      <div><dt>Modeled cost</dt><dd>{costLabel(metrics?.modeledCost ?? null, metrics?.costModel?.currency)}</dd></div>
      {metrics && metrics.allocatedIdleCost !== null && <div><dt>Included worker idle cost</dt>
        <dd>{costLabel(metrics.allocatedIdleCost, metrics.costModel?.currency)}</dd>
      </div>}
    </dl>}
    {metrics?.unavailableReason && <p className="muted">{metrics.unavailableReason}</p>}
  </section>;
}

function measureDisplayedRevision(snapshot: RunSnapshot, element: HTMLElement) {
  let nextFrame = 0;
  const beforePaint = window.requestAnimationFrame(() => {
    nextFrame = window.requestAnimationFrame(() => {
      if (document.visibilityState !== 'visible' || !element.isConnected
        || element.dataset.revision !== String(snapshot.revision)) return;
      const displayedNodes = new Map(Array.from(element.querySelectorAll<HTMLElement>('[data-run-node], [data-mobile-run-node]'))
        .filter(node => node.getClientRects().length > 0)
        .map(node => [node.dataset.runNode ?? node.dataset.mobileRunNode, node.dataset.nodeStatus]));
      if (!snapshot.states.every(node => displayedNodes.get(node.nodeId) === node.status)) return;

      window.dispatchEvent(new CustomEvent('visual-cloud:run-rendered', {
        detail: {
          runId: snapshot.run.id,
          revision: snapshot.revision,
          observedAt: snapshot.observedAt,
          displayedAt: Date.now(),
          nodes: snapshot.states.map(({ nodeId, status }) => ({ nodeId, status })),
        },
      }));
    });
  });
  return () => {
    window.cancelAnimationFrame(beforePaint);
    window.cancelAnimationFrame(nextFrame);
  };
}

type RunViewProps = {
  runId: string;
  navigate: (path: string) => void;
  replayFromStart?: boolean;
};

function RunForId({ runId, navigate, replayFromStart = false }: RunViewProps) {
  const { snapshot, stale, error, correlationId, refresh } = useRun(runId, replayFromStart);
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
    <header className="page-header run-heading">
      <h1 ref={runHeading} tabIndex={-1}>Run status</h1>
      <Button size="small" onClick={() => navigate('/workflows')}>Workflows</Button>
    </header>
    <section className="panel run-panel" role={error ? 'alert' : 'status'}>
      <p>{error ?? 'Loading run…'}</p>
      {correlationId && <p>
        <code>{correlationId}</code>
        {navigator.clipboard && <Button size="small" onClick={() => {
          void navigator.clipboard.writeText(correlationId).then(() => setCopied(true)).catch(() => setCopied(false));
        }}>{copied ? 'Copied' : 'Copy reference'}</Button>}
      </p>}
      {error && <Button size="small" variant="outlined" onClick={() => { setCopied(false); refresh(); }}>Retry</Button>}
    </section>
  </div>;

  const version = snapshot.workflow.version;
  const refreshMeasurements = isTerminal(snapshot.run.status) ? refresh : undefined;
  if (canInspect) {
    return <RunNodeDetails key={selectedId} snapshot={snapshot} nodeId={selectedId} close={closeDetails}
      refresh={refreshMeasurements} />;
  }
  const runAgainUrl = `/workflows/${encodeURIComponent(snapshot.workflow.id)}/versions/${encodeURIComponent(version.id)}/launch`;
  const displayStatus = snapshot.run.cancelRequestedAt && ['ACCEPTED', 'RUNNING'].includes(snapshot.run.status)
    ? 'CANCELLING' : snapshot.run.status;
  return <div className="page run-page" ref={runPanel} data-revision={snapshot.revision}>
    <header className="page-header run-heading">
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
        {refreshMeasurements && <Button size="small" variant="outlined" onClick={refreshMeasurements}>Refresh measurements</Button>}
        {snapshot.canRunAgain && <Button size="small" variant="outlined" onClick={() => navigate(runAgainUrl)}>New run</Button>}
      </div>
    </header>
    <div className="run-facts">
      <div role="status" aria-label="Run status"><RunStatus value={displayStatus} /></div>
      <span>{readablePriority(snapshot.run.priority)} priority</span>
      <span title={snapshot.input.name}>{snapshot.input.name} · {sizeLabel(snapshot.input.bytes)}{snapshot.input.image && ` · ${imageDescription(snapshot.input.image)}`}</span>
    </div>
    {stale && <div className="run-warning run-offline" role="status">
      Connection interrupted. Last observed <time dateTime={snapshot.observedAt}>{dateLabel(snapshot.observedAt)}</time>.
      Reconnecting…
    </div>}
    <SavedGraph snapshot={snapshot} open={openDetails} />
    <RunActivity snapshot={snapshot} inspect={openDetails} />
    <RunArtifacts snapshot={snapshot} />
    {isMock && <Dialog open={confirmCancel} onClose={() => {
      if (!cancelling) setConfirmCancel(false);
    }} aria-labelledby="cancel-run-title" aria-describedby="cancel-run-description">
      <DialogTitle id="cancel-run-title">Cancel this run?</DialogTitle>
      <DialogContent>
        <p id="cancel-run-description">Cancel the demo run and keep work that has already completed.</p>
        {cancelError && <p role="alert">Could not request cancellation. Try again.</p>}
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
