import { Background, Controls, Handle, Position, ReactFlow, type Node, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Panel } from '../shared/ui';
import type { RunSnapshot } from './model';
import { RunStatus, statusName } from './presentation';

type RunNodeAction = {
  title: string;
  status: string;
  reason?: string | null;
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
    {data.reason && <span className="run-step-reason">{data.reason}</span>}
    {data.status === 'RUNNING' && <span className="run-step-progress" aria-hidden="true" />}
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

export function SavedGraph({ snapshot, open }: {
  snapshot: RunSnapshot; open: (nodeId: string, element: HTMLElement) => void;
}) {
  const stateById = new Map(snapshot.states.map(state => [state.nodeId, state]));
  const nodes: TileNode[] = snapshot.workflow.nodes.map(node => ({
    id: node.id, type: 'run',
    position: { x: node.x, y: node.y },
    data: {
      title: node.title,
      status: stateById.get(node.id)?.status ?? 'PENDING',
      reason: stateById.get(node.id)?.reason,
      open: element => open(node.id, element),
    },
  }));
  const edges = snapshot.workflow.edges.map(edge => ({ id: `${edge.source}/${edge.target}`, ...edge }));

  // Use the compact ordered chain only if saved edges form a single linear path.
  // Nonlinear graphs retain their saved topology rather than implying serial execution.
  const inbound = new Set(edges.map(edge => edge.target));
  const roots = nodes.filter(node => !inbound.has(node.id));
  const steps: TileNode[] = [];
  if (roots.length === 1 && edges.length === nodes.length - 1) {
    let next: TileNode | undefined = roots[0];
    while (next && !steps.includes(next)) {
      steps.push(next);
      const outgoing = edges.filter(edge => edge.source === next?.id);
      next = outgoing.length === 1 ? nodes.find(node => node.id === outgoing[0].target) : undefined;
    }
  }
  const linear = steps.length === nodes.length && nodes.length > 0;
  return <Panel as="section" className="run-graph-panel" aria-label="Saved workflow graph">
    {linear ? <ol className="run-step-chain" aria-label="Workflow steps">
      {steps.map(({ id, data }) => <li key={id}><RunNodeButton id={id} data={data} /></li>)}
    </ol> : <>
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

