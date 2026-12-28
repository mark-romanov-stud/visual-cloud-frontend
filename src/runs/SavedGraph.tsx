import { Background, Controls, Handle, Position, ReactFlow, type Node, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { OperationIcon, Panel } from '../shared/ui';
import { useThemeMode } from '../shared/ui/theme-mode';
import { Check, X, Minus, AlertCircle } from 'lucide-react';
import { operationIcons } from '../shared/ui';
import type { RunSnapshot } from './model';
import { orderedRunNodeIds, RunStatus, statusName } from './presentation';

type RunNodeAction = {
  title: string;
  status: string;
  reason?: string | null;
  selected?: boolean;
  open: (element: HTMLElement) => void;
};

type TileNode = Node<RunNodeAction, 'run'>;

function RunNodeButton({ id, data, mobile = false, compact = false }: { id: string; data: RunNodeAction; mobile?: boolean; compact?: boolean }) {
  // A run snapshot has no authoritative operation code. Exact canonical labels
  // get a decorative operation icon, while arbitrary custom titles stay neutral.
  const possibleCode = data.title.toLowerCase();
  const code = operationIcons.has(possibleCode) ? possibleCode : 'unknown';
  const StatusIcon = data.status === 'SUCCEEDED' ? Check : data.status === 'FAILED' ? AlertCircle
    : data.status === 'CANCELLED' ? X : data.status === 'SKIPPED' ? Minus : undefined;
  return <button
    className={`nodrag nopan run-tile run-tile--${data.status.toLowerCase()}${compact ? ' run-tile--compact' : ''}`}
    data-operation={code}
    title={`${data.title} · ${statusName(data.status)}${data.reason ? ' · ' + data.reason : ''}`}
    type="button"
    data-run-node={mobile ? undefined : id}
    data-mobile-run-node={mobile ? id : undefined}
    data-node-status={data.status}
    onClick={event => data.open(event.currentTarget)}
    aria-label={`${data.title} · ${statusName(data.status)}`}
    aria-pressed={data.selected}
  >
    {compact && <span className="run-operation-icon" aria-hidden="true"><OperationIcon code={code} />{StatusIcon && <span className="run-operation-mark"><StatusIcon size={10} strokeWidth={3} /></span>}</span>}
    {!compact && <><strong>{data.title}</strong><RunStatus value={data.status} /></>}
    {data.reason && !compact && <span className="run-step-reason">{data.reason}</span>}
    {data.status === 'RUNNING' && !compact && <span className="run-step-progress" aria-hidden="true" />}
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

export function SavedGraph({ snapshot, open, selectedId }: {
  snapshot: RunSnapshot; selectedId?: string | null; open: (nodeId: string, element: HTMLElement) => void;
}) {
  const { mode } = useThemeMode();
  const stateById = new Map(snapshot.states.map(state => [state.nodeId, state]));
  const nodes: TileNode[] = snapshot.workflow.nodes.map(node => ({
    id: node.id, type: 'run',
    position: { x: node.x, y: node.y },
    data: {
      title: node.title,
      selected: node.id === selectedId,
      status: stateById.get(node.id)?.status ?? 'PENDING',
      reason: stateById.get(node.id)?.reason,
      open: element => open(node.id, element),
    },
  }));
  const edges = snapshot.workflow.edges.map(edge => ({ id: `${edge.source}/${edge.target}`, ...edge }));

  // Use the compact ordered chain only if saved edges form a single linear path.
  // Nonlinear graphs retain their saved topology rather than implying serial execution.
  const ordered = orderedRunNodeIds(snapshot);
  const steps = ordered?.map(id => nodes.find(node => node.id === id)!) ?? [];
  const linear = ordered !== null;
  return <Panel as="section" className={`run-graph-panel${linear ? ' run-graph-panel--compact' : ''}`} aria-label="Saved workflow graph">
    {linear ? <>
    <ol className="run-step-chain" aria-label="Workflow steps">
      {steps.map(({ id, data }) => <li key={id} data-step-status={data.status}><RunNodeButton id={id} data={data} compact /></li>)}
    </ol>
    </> : <>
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
        className={mode === 'dark' ? 'dark' : undefined}
      >
        <Background gap={18} size={1} color="var(--line)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
    <ul className="run-mobile-nodes" aria-label="Block statuses">
      {nodes.map(({ id, data }) => <li key={id}><RunNodeButton id={id} data={data} mobile /></li>)}
    </ul>
    </>}
    <p className="muted run-graph-caption">
      Saved configuration · v{snapshot.workflow.version.version} · {snapshot.workflow.nodes.length} blocks
    </p>
  </Panel>;
}

