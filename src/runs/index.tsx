import { useEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import {
  Background, Controls, Handle, Position, ReactFlow, type Node, type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { RunArtifacts } from './artifacts';
import { RunNodeDetails } from './details';
import { type RunSnapshot } from './model';
import { costLabel, dateLabel, durationLabel, readablePriority, RunStatus, sizeLabel, statusName } from './presentation';
import { useRun } from './use-run';
import './run.css';

type TileNode = Node<{
  title: string;
  status: string;
  open: (element: HTMLElement) => void;
}, 'run'>;

function RunTile({ id, data }: NodeProps<TileNode>) {
  return <>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <button
      className={`nodrag nopan run-tile run-tile--${data.status.toLowerCase()}`}
      type="button"
      data-run-node={id}
      data-node-status={data.status}
      onClick={event => data.open(event.currentTarget)}
      aria-label={`${data.title} · ${statusName(data.status)}`}
    >
      <strong>{data.title}</strong><RunStatus value={data.status} />
    </button>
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
      {attention && <Button size="small" variant="outlined" onClick={event => inspect(attention.nodeId, event.currentTarget)}>
        Inspect block
      </Button>}
    </div>
    {attention?.reason && <p className="muted">{attention.reason}</p>}
    {explanations.length > 0 && <ul className="run-reasons">
      {explanations.map(node => <li key={node.nodeId}>
        {snapshot.workflow.nodes.find(item => item.id === node.nodeId)?.title}: {node.reason}
      </li>)}
    </ul>}
    {metrics && <dl className="run-data run-metrics">
      <div><dt>Observed duration</dt><dd>{durationLabel(metrics.observedMs)}</dd></div>
      <div><dt>Modeled cost</dt><dd>{costLabel(metrics.modeledCost, metrics.costModel?.currency)}</dd></div>
      {metrics.allocatedIdleCost !== null && <div><dt>Included worker idle cost</dt>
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
      const displayedNodes = new Map(Array.from(element.querySelectorAll<HTMLElement>('[data-run-node]'))
        .map(node => [node.dataset.runNode, node.dataset.nodeStatus]));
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
  measureReplay?: boolean;
};

function RunForId({ runId, navigate, measureReplay = false }: RunViewProps) {
  const { snapshot, stale, error, correlationId, refresh } = useRun(runId, measureReplay);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const runPanel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!measureReplay || !snapshot || selectedId || !runPanel.current) return;
    return measureDisplayedRevision(snapshot, runPanel.current);
  }, [snapshot, selectedId, measureReplay]);

  function openDetails(nodeId: string, from: HTMLElement) {
    trigger.current = from;
    setSelectedId(nodeId);
  }

  function closeDetails() {
    setSelectedId(null);
    window.requestAnimationFrame(() => {
      if (trigger.current?.isConnected) {
        trigger.current.focus();
      } else {
        Array.from(runPanel.current?.querySelectorAll<HTMLElement>('[data-run-node]') ?? [])
          .find(element => element.dataset.runNode === selectedId)?.focus();
      }
    });
  }

  if (!snapshot) return <div className="page run-page">
    <header className="page-header run-heading">
      <h1>Run status</h1>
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
  const canInspect = selectedId && snapshot.workflow.nodes.some(node => node.id === selectedId);
  if (canInspect) {
    return <RunNodeDetails key={selectedId} snapshot={snapshot} nodeId={selectedId} close={closeDetails} />;
  }

  const runAgainUrl = `/workflows/${encodeURIComponent(snapshot.workflow.id)}/versions/${encodeURIComponent(version.id)}/launch`;
  const displayStatus = snapshot.run.cancelRequestedAt && ['ACCEPTED', 'RUNNING'].includes(snapshot.run.status)
    ? 'CANCELLING' : snapshot.run.status;
  return <div className="page run-page" ref={runPanel} data-revision={snapshot.revision}>
    <header className="page-header run-heading">
      <div>
        <p className="run-path">Workflows / {snapshot.workflow.name} / Run</p>
        <h1>{snapshot.workflow.name}</h1>
        <p className="muted">Run {runId.slice(0, 8)} · Exact saved version v{version.version} · {dateLabel(snapshot.run.acceptedAt)}</p>
      </div>
      {snapshot.canRunAgain && <Button size="small" variant="outlined" onClick={() => navigate(runAgainUrl)}>New run</Button>}
    </header>
    <div className="run-facts">
      <div role="status" aria-label="Run status"><RunStatus value={displayStatus} /></div>
      <span>{readablePriority(snapshot.run.priority)} priority</span>
      <span title={snapshot.input.name}>{snapshot.input.name} · {sizeLabel(snapshot.input.bytes)}</span>
    </div>
    {stale && <div className="run-warning run-offline" role="status">
      Connection interrupted. Last observed <time dateTime={snapshot.observedAt}>{dateLabel(snapshot.observedAt)}</time>.
      Reconnecting…
    </div>}
    <SavedGraph snapshot={snapshot} open={openDetails} />
    <RunActivity snapshot={snapshot} inspect={openDetails} />
    <RunArtifacts snapshot={snapshot} />
  </div>;
}

export function RunView(props: RunViewProps) {
  return <RunForId key={props.runId} {...props} />;
}
