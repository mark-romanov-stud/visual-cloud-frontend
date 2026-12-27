import { Background, Controls, Handle, Position, ReactFlow, type Node, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Panel } from '../shared/ui';
import type { RunSnapshot } from './model';
import { RunStatus, statusName } from './presentation';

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
      open: element => open(node.id, element),
    },
  }));
  const edges = snapshot.workflow.edges.map(edge => ({ id: `${edge.source}/${edge.target}`, ...edge }));

  return <Panel as="section" className="run-graph-panel" aria-label="Saved workflow graph">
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
    <p className="muted run-graph-caption">
      Saved configuration · v{snapshot.workflow.version.version} · {snapshot.workflow.nodes.length} blocks
    </p>
  </Panel>;
}

