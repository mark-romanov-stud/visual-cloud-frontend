import { useId, useState, type MouseEvent } from 'react';
import { X } from 'lucide-react';
import { Popover, useMediaQuery } from '@mui/material';
import { OperationIcon } from '../../shared/ui';
import { versionSteps, type WorkflowInfo } from '../model';

interface Props {
  workflow: Extract<WorkflowInfo, { kind: 'loaded' }>;
}

function parameterLabel(name: string) {
  return name.replaceAll('_', ' ').replace(/^./, char => char.toUpperCase());
}

function parameterValue(value: unknown): string {
  if (typeof value === 'string') return value || 'Empty string';
  if (value === null) return 'None';
  return JSON.stringify(value) ?? 'Unavailable';
}

const filterSymbols = new Map([['GT', '>'], ['LT', '<'], ['EQ', '=']]);

function displayParameters(operationCode: string | undefined, parameters: Record<string, unknown>) {
  const { column, operator, value } = parameters;
  const symbol = typeof operator === 'string' ? filterSymbols.get(operator) : undefined;
  // Render the editor’s known CSV filter predicates as a readable condition.
  // Preserve all other parameters, including unknown future operators.
  if (operationCode === 'filter' && typeof column === 'string' && column && symbol &&
      (typeof value === 'string' || typeof value === 'number')) {
    const condition = `${column} ${symbol} ${typeof value === 'string' ? JSON.stringify(value) : value}`;
    return [['Condition', condition], ...Object.entries(parameters)
      .filter(([name]) => !['column', 'operator', 'value'].includes(name))
      .map(([name, parameter]) => [parameterLabel(name), parameterValue(parameter)])];
  }
  return Object.entries(parameters).map(([name, parameter]) => [parameterLabel(name), parameterValue(parameter)]);
}

/** Saved-version step icons inspect immutable parameters, not the editor draft. */
export function SavedWorkflowPanel({ workflow }: Props) {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const titleId = useId();
  const panelId = useId();
  const [selection, setSelection] = useState<{ id: string; anchor: HTMLButtonElement } | null>(null);
  const nodes = new Map(workflow.version.graph.nodes.map(node => [node.id, node]));
  const operations = new Map(workflow.version.operations.map(operation => [operation.id, operation]));
  const selectedNode = selection && nodes.get(selection.id);
  const selectedOperation = selectedNode && operations.get(selectedNode.operation_version_id);
  const selectedPosition = selection && versionSteps(workflow.version).findIndex(([id]) => id === selection.id);

  function inspect(id: string, event: MouseEvent<HTMLButtonElement>) {
    setSelection({ id, anchor: event.currentTarget });
  }

  return (
    <section className="launch-workflow" aria-label="Saved workflow">
      <ol className="launch-step-chain" aria-label="Workflow steps">
        {versionSteps(workflow.version).map(([id, label], index) => {
          const node = nodes.get(id);
          const operation = node && operations.get(node.operation_version_id);
          return (
            <li key={id}>
              <button type="button" className="launch-step" data-operation={operation?.code ?? 'unknown'}
                aria-label={`Step ${index + 1}: ${label}`} aria-haspopup="dialog"
                aria-expanded={selection?.id === id} aria-controls={selection?.id === id ? panelId : undefined}
                title={label} onClick={(event) => inspect(id, event)}>
                <OperationIcon code={operation?.code} />
                <span className="launch-sr-only">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <h2 className="launch-workflow-name">{workflow.name}</h2>
      <p className="muted launch-workflow-meta">Saved version v{workflow.version.version} · {workflow.version.graph.nodes.length} sequential blocks</p>
      {selectedNode && selection && (
        <Popover open transitionDuration={reducedMotion ? 0 : 'auto'} onClose={() => setSelection(null)}
          anchorEl={selection.anchor}
          anchorOrigin={{ vertical: selection.anchor.offsetHeight + 16, horizontal: 'center' }}
          transformOrigin={{ vertical: 'top', horizontal: 'center' }}
          marginThreshold={14}
          slotProps={{ paper: { className: 'launch-step-popover', role: 'dialog', 'aria-modal': true,
            'aria-labelledby': titleId, sx: { width: 'min(392px, calc(100vw - 28px))', maxHeight: 'calc(100dvh - 28px)',
              borderRadius: '16px' } } }}>

          <div className="launch-step-detail" id={panelId}>
            <header>
              <OperationIcon code={selectedOperation?.code} />
              <div className="launch-step-detail-title">
                <h3 id={titleId}>{selectedNode.title}</h3>
                <p className="muted">{selectedOperation?.title ?? 'Operation'} · Step {(selectedPosition ?? 0) + 1} of {workflow.version.graph.nodes.length}</p>
              </div>
              <button className="launch-icon-button" type="button" aria-label="Close step details"
                onClick={() => setSelection(null)}><X size={18} aria-hidden="true" /></button>
            </header>
            {Object.keys(selectedNode.parameters).length > 0 ? (
              <dl className="launch-parameters">
                {displayParameters(selectedOperation?.code, selectedNode.parameters).map(([label, value], index) => (
                  <div key={`${index}:${label}`}>
                    <dt>{label}</dt>
                    <dd><code>{value}</code></dd>
                  </div>
                ))}
              </dl>
            ) : <p className="muted">No saved parameters.</p>}
            <p className="muted">Inspection only. Edit the workflow to change its saved parameters.</p>
          </div>
        </Popover>
      )}
    </section>
  );
}
