import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import {
  Background, Controls, EdgeChangeset, Handle, NodeChangeset, Position, ReactFlow,
  type Connection, type Edge, type NodeProps, type OnEdgesChange, type OnNodesChange,
} from '@xyflow/react'
import { ArrowLeftRight, FileDown, Filter, Scan, ShieldCheck, Workflow } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { ApiError } from '../api'
import type { InputCapabilities, InputKind } from '../contracts/capabilities'
import {
  getOperations, getWorkflow, getWorkflowVersion, launchPath, lookupSave, saveWorkflow,
  type Operation, type SaveResponse, workflowInputKind,
} from './api'
import {
  comparisonOptions, connectionError, defaultsFor, delimiterOptions, edgeId,
  fromCanonical, graphPayload, imageFormatOptions, supportsOperation, validateDraft, type Block, type Diagnostic,
} from './graph'
import '@xyflow/react/dist/style.css'
import './workflows.css'

interface Props {
  workflowId?: string
  navigate: (path: string) => void
  capabilities: InputCapabilities
}

interface PendingSave {
  fingerprint: string
  key: string
  uncertain: boolean
}

interface LeaveIntent {
  path: string
  resume?: () => void
}

const operationIcons = new Map([
  ['validate', ShieldCheck],
  ['filter', Filter],
  ['transform', ArrowLeftRight],
  ['export', FileDown],
  ['resize', Scan],
])

function OperationBlock({ data, selected }: NodeProps<Block>) {
  const Icon = operationIcons.get(data.operation?.code ?? '') ?? Workflow
  return (
    <div className={`wf-block${selected ? ' wf-block-selected' : ''}${data.invalid ? ' wf-block-invalid' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <div className="wf-block-title">
        <Icon size={16} aria-hidden="true" />
        <strong>{data.title || 'Unnamed block'}</strong>
      </div>
      <small className="muted">{data.operation?.title ?? 'Unavailable operation'} · {data.operation?.input_kind ?? 'Unknown input'}</small>
      {data.invalid && <span className="wf-block-status">Needs attention</span>}
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

const nodeTypes = { operation: OperationBlock }

function diagnosticNode(error: Diagnostic, nodes: Block[]) {
  const index = /^graph\.nodes\[(\d+)\]/.exec(error.path)?.[1]
  return error.node_client_id ?? (index === undefined ? undefined : nodes[Number(index)]?.id)
}

function fieldDiagnostic(errors: Diagnostic[], suffix: string) {
  return errors.find((item) => item.path === suffix || item.path.endsWith(`.${suffix}`))?.message
}

function asFieldValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="wf-field">
      <span>{label}</span>
      {children}
      {error && <small className="wf-field-error">{error}</small>}
    </label>
  )
}

function BlockParameters({ node, update, errors, disabled }: {
  node: Block
  update: (key: string, value: unknown) => void
  errors: Diagnostic[]
  disabled: boolean
}) {
  const { parameters, operation } = node.data
  const textInput = (label: string, field: string) => {
    const error = fieldDiagnostic(errors, field)
    return (
      <Field label={label} error={error}>
        <input
          aria-invalid={Boolean(error)}
          disabled={disabled}
          value={asFieldValue(parameters[field])}
          onChange={(event) => update(field, event.target.value)}
        />
      </Field>
    )
  }

  if (operation?.input_kind === 'IMAGE') {
    if (operation.code === 'resize') return <>
      {textInput('Maximum width (px)', 'max_width')}
      {textInput('Maximum height (px)', 'max_height')}
      <p className="muted">Fits inside the bounds without enlarging or cropping. Produces PNG.</p>
    </>
    if (operation.code === 'export') {
      const error = fieldDiagnostic(errors, 'format')
      return <>
        <Field label="Output format" error={error}>
          <select aria-invalid={Boolean(error)} disabled={disabled} value={asFieldValue(parameters.format)}
            onChange={(event) => update('format', event.target.value)}>
            {imageFormatOptions(operation).map(format => <option key={format} value={format}>{format}</option>)}
          </select>
        </Field>
        {parameters.format === 'JPEG' && textInput('Quality', 'quality')}
        <p className="muted">JPEG requires quality 1–100 and at most 65,500 px per side. PNG is lossless.</p>
      </>
    }
    return <p className="muted">This image operation cannot be edited.</p>
  }
  switch (operation?.code) {
    case 'validate': {
      const error = fieldDiagnostic(errors, 'required_columns')
      return (
        <Field label="Required columns (comma-separated)" error={error}>
          <input
            aria-invalid={Boolean(error)}
            disabled={disabled}
            value={Array.isArray(parameters.required_columns) ? parameters.required_columns.join(',') : ''}
            onChange={(event) => update('required_columns', event.target.value.split(','))}
          />
        </Field>
      )
    }
    case 'filter': {
      const operatorError = fieldDiagnostic(errors, 'operator')
      const valueError = fieldDiagnostic(errors, 'value')
      const operatorLabels: Record<string, string> = { GT: 'Greater than', LT: 'Less than', EQ: 'Equal to' }
      return (
        <>
          {textInput('Column', 'column')}
          <Field label="Comparison" error={operatorError}>
            <select
              aria-invalid={Boolean(operatorError)}
              disabled={disabled}
              value={asFieldValue(parameters.operator)}
              onChange={(event) => update('operator', event.target.value)}
            >
              {comparisonOptions(operation).map((option) =>
                <option key={option} value={option}>{operatorLabels[option] ?? option}</option>)}
            </select>
          </Field>
          <Field label="Value" error={valueError}>
            <input
              inputMode="decimal"
              aria-invalid={Boolean(valueError)}
              disabled={disabled}
              value={asFieldValue(parameters.value)}
              onChange={(event) => update('value', event.target.value)}
            />
          </Field>
          <p className="muted">Keeps matching rows. No matches produce a valid empty result.</p>
        </>
      )
    }
    case 'transform':
      return <>{textInput('Source column', 'source')}{textInput('New column name', 'target')}</>
    case 'export': {
      const error = fieldDiagnostic(errors, 'delimiter')
      const delimiterLabels: Record<string, string> = { ',': 'Comma (,)', ';': 'Semicolon (;)' }
      return (
        <Field label="Delimiter" error={error}>
          <select
            aria-invalid={Boolean(error)}
            disabled={disabled}
            value={asFieldValue(parameters.delimiter)}
            onChange={(event) => update('delimiter', event.target.value)}
          >
            {delimiterOptions(operation).map((option) => (
              <option key={option} value={option}>{delimiterLabels[option] ?? option}</option>
            ))}
          </select>
        </Field>
      )
    }
    default:
      return <p className="muted">This operation cannot be edited in the CSV editor.</p>
  }
}

function errorText(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'This workflow is unavailable.'
    return error.message || fallback
  }
  return fallback
}

function isUnknownOutcome(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status === 0 || error.status === 408 || error.status >= 500
}

export function WorkflowEditor({ workflowId, navigate, capabilities }: Props) {
  const [kind, setKind] = useState<InputKind>('CSV')
  const imageEnabled = capabilities.kinds.includes('IMAGE')
  const [operations, setOperations] = useState<Operation[]>([])
  const [knownOperations, setKnownOperations] = useState(new Map<string, Operation>())
  const [nodes, setNodes] = useState<Block[]>([])
  const [edges, setEdges] = useState<Edge[]>([])
  const [name, setName] = useState('')
  const [latest, setLatest] = useState<{ id: string; version: number } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [chosenTarget, setChosenTarget] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [loadCount, setLoadCount] = useState(0)
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<Diagnostic[]>([])
  const [hasConflict, setHasConflict] = useState(false)
  const [correlationId, setCorrelationId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [leaveTo, setLeaveTo] = useState<LeaveIntent | null>(null)

  const pending = useRef<PendingSave | null>(null)
  const request = useRef<AbortController | null>(null)
  const dirtyRef = useRef(false)
  const diagnostics = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setLoadError('')
      try {
        const [catalog, workflow] = await Promise.all([
          Promise.all([getOperations(controller.signal), ...(imageEnabled ? [getOperations(controller.signal, 'IMAGE')] : [])]).then(items => items.flat()),
          workflowId ? getWorkflow(workflowId, controller.signal) : Promise.resolve(null),
        ])
        const version = workflow?.latest_version
          ? await getWorkflowVersion(workflow.latest_version.id, controller.signal)
          : null
        if (controller.signal.aborted) return
        if (version && version.workflow_id !== workflowId) throw new Error('Invalid workflow ownership.')
        if (version) {
          const inputKind = workflowInputKind(version)
          if (!inputKind || (inputKind === 'IMAGE' && !imageEnabled)) {
            setLoadError('The saved workflow requires an input type that is not available in this session.')
            return
          }
          setKind(inputKind)
        }
        const allOperations = new Map([...catalog, ...(version?.operations ?? [])].map((operation) => [operation.id, operation]))
        setKnownOperations(allOperations)
        setOperations(catalog.filter(supportsOperation))
        setName(workflow?.name ?? '')
        setLatest(version)
        if (version) {
          const graph = fromCanonical(version.graph, allOperations)
          setNodes(graph.nodes.map((node, index) => index === 0 ? { ...node, selected: true } : node))
          setEdges(graph.edges)
          setSelected(graph.nodes[0]?.id ?? null)
        }
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(errorText(error, 'The editor could not be loaded.'))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [loadCount, workflowId, imageEnabled])

  useEffect(() => {
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    const interceptNavigation = (event: Event) => {
      if (!dirtyRef.current || !(event instanceof CustomEvent)) return
      const path: unknown = event.detail?.path
      const resume: unknown = event.detail?.resume
      if (typeof path === 'string' && path !== window.location.pathname) {
        event.preventDefault()
        setLeaveTo({ path, ...(typeof resume === 'function' ? { resume: () => resume() } : {}) })
      }
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    window.addEventListener('app:navigate', interceptNavigation)
    return () => {
      window.removeEventListener('beforeunload', warnBeforeUnload)
      window.removeEventListener('app:navigate', interceptNavigation)
      request.current?.abort()
    }
  }, [])

  function markDirty() {
    dirtyRef.current = true
    setDirty(true)
    setMessage('')
    setCorrelationId(null)
    setCopied(false)
  }

  function showErrors(next: Diagnostic[], summary: string) {
    setErrors(next)
    setMessage(summary)
    const firstNode = next.map((item) => diagnosticNode(item, nodes)).find(Boolean)
    if (firstNode) {
      setSelected(firstNode)
      setNodes((current) => current.map((node) => ({ ...node, selected: node.id === firstNode })))
    }
    window.requestAnimationFrame(() => diagnostics.current?.focus())
  }

  function addBlock(operation: Operation) {
    if (nodes.length >= 30 || saving) return
    const id = crypto.randomUUID()
    const row = Math.floor(nodes.length / 4)
    const position = { x: 30 + (nodes.length % 4) * 184, y: 42 + row * 125 }
    setNodes((current) => [
      ...current.map((node) => ({ ...node, selected: false })),
      {
        id,
        position,
        type: 'operation',
        selected: true,
        data: {
          operationId: operation.id,
          operation,
          title: operation.title,
          parameters: defaultsFor(operation),
        },
      },
    ])
    setSelected(id)
    setChosenTarget('')
    markDirty()
  }

  function connect({ source, target }: Pick<Connection, 'source' | 'target'>) {
    if (saving) return
    const error = connectionError(nodes, edges, source, target)
    if (error) {
      setMessage(error)
      return
    }
    setEdges((current) => [...current, { id: edgeId(source, target), source, target }])
    setChosenTarget('')
    markDirty()
  }

  const changeNodes: OnNodesChange<Block> = (changes) => {
    const relevant = saving
      ? new NodeChangeset<Block>(changes.toArray().filter((change) => change.type !== 'position' && change.type !== 'remove'))
      : changes
    const removed = new Set(relevant.getByType('remove').map((change) => change.id))
    const nextSelected = relevant.getByType('select').find((change) => change.selected)
    if (nextSelected) {
      setSelected(nextSelected.id)
      setChosenTarget('')
    }
    setNodes((current) => relevant.applyTo(current))
    if (removed.size) {
      setEdges((current) => current.filter((edge) => !removed.has(edge.source) && !removed.has(edge.target)))
      if (selected && removed.has(selected)) setSelected(null)
      setErrors((current) => current.filter((item) => !item.node_client_id || !removed.has(item.node_client_id)))
    }
    if (removed.size || relevant.getByType('position').some((change) => change.position)) {
      markDirty()
    }
  }

  const changeEdges: OnEdgesChange<Edge> = (changes) => {
    const relevant = saving ? new EdgeChangeset<Edge>(changes.toArray().filter((change) => change.type !== 'remove')) : changes
    if (relevant.getByType('select').some((change) => change.selected)) setSelected(null)
    setEdges((current) => relevant.applyTo(current))
    if (relevant.getByType('remove').length) markDirty()
  }

  function updateBlock(nodeId: string, updater: (node: Block) => Block) {
    setNodes((current) => current.map((node) => node.id === nodeId ? updater(node) : node))
    setErrors((current) => current.filter((item) => diagnosticNode(item, nodes) !== nodeId))
    markDirty()
  }

  function removeBlock(nodeId: string) {
    changeNodes(new NodeChangeset<Block>([{ type: 'remove', id: nodeId }]))
  }

  function removeConnection(id: string) {
    changeEdges(new EdgeChangeset<Edge>([{ type: 'remove', id }]))
  }

  function openRun(response: SaveResponse) {
    const graph = fromCanonical(response.graph, knownOperations)
    setNodes(graph.nodes)
    setEdges(graph.edges)
    setLatest(response.version)
    pending.current = null
    dirtyRef.current = false
    setDirty(false)
    navigate(launchPath(response.workflow.id, response.version.id))
  }

  async function sendSave() {
    if (request.current || loading) return
    const problems = validateDraft(name, nodes, edges)
    if (problems.length) {
      showErrors(problems, 'Fix the marked fields and connections to save.')
      return
    }
    setErrors([])
    setMessage('')
    setHasConflict(false)
    setCorrelationId(null)

    const graph = graphPayload(nodes, edges)
    const content = workflowId
      ? { base_version_id: latest?.id ?? null, graph }
      : { name: name.trim(), graph }
    const fingerprint = JSON.stringify(content)
    const old = pending.current
    const attempt = old?.fingerprint === fingerprint
      ? old
      : { fingerprint, key: crypto.randomUUID(), uncertain: false }
    const path = workflowId ? `/workflows/${encodeURIComponent(workflowId)}/versions` : '/workflows'
    pending.current = attempt

    const lifetime = new AbortController()
    request.current = lifetime
    setSaving(true)
    const operationSignal = () => AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)])
    const originalPost = () => saveWorkflow(path, { ...content, request_key: attempt.key }, operationSignal())

    async function lookup(): Promise<SaveResponse | null> {
      try {
        return await lookupSave(attempt.key, operationSignal())
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }
    }

    try {
      if (attempt.uncertain) {
        const recovered = await lookup()
        if (recovered && !lifetime.signal.aborted) {
          openRun(recovered)
          return
        }
      }

      try {
        const response = await originalPost()
        if (!lifetime.signal.aborted) openRun(response)
      } catch (error) {
        if (lifetime.signal.aborted || !isUnknownOutcome(error)) throw error
        attempt.uncertain = true
        const recovered = await lookup()
        if (lifetime.signal.aborted) return
        if (recovered) openRun(recovered)
        else setMessage('The save could not be confirmed. Your edits are here. Save again to check and safely retry.')
      }
    } catch (error) {
      if (lifetime.signal.aborted) return
      if (error instanceof ApiError) {
        setHasConflict(error.code === 'VERSION_CONFLICT')
        setCorrelationId(error.correlationId ?? null)
        showErrors(error.fieldErrors, errorText(error, 'The workflow could not be saved.'))
      } else {
        setMessage(attempt.uncertain
          ? 'The save could not be confirmed. Your edits are here. Save again to check its status.'
          : 'The workflow could not be saved. Your edits are here.')
      }
    } finally {
      if (request.current === lifetime) request.current = null
      if (!lifetime.signal.aborted) setSaving(false)
    }
  }

  const displayNodes = useMemo(() => {
    const invalid = new Set(errors.map((item) => diagnosticNode(item, nodes)).filter(Boolean))
    return nodes.map((node) => ({ ...node, data: { ...node.data, invalid: invalid.has(node.id) } }))
  }, [errors, nodes])

  const displayEdges = useMemo(() => {
    const invalid = new Set(errors.flatMap((item) => {
      if (!item.edge) return []
      return [edgeId(item.edge.source_client_id, item.edge.target_client_id)]
    }))
    return edges.map((edge) => invalid.has(edge.id) ? { ...edge, className: 'wf-edge-invalid' } : edge)
  }, [edges, errors])

  const visibleOperations = operations.filter(operation => operation.input_kind === kind)
  const current = nodes.find((node) => node.id === selected)
  const selectedEdge = edges.find((edge) => edge.selected)
  const selectedErrors = errors.filter((item) => diagnosticNode(item, nodes) === selected)
  const outgoing = current && edges.find((edge) => edge.source === current.id)

  function selectTarget(event: ChangeEvent<HTMLSelectElement>) {
    setChosenTarget(event.target.value)
  }

  return (
    <section className="page wf-page wf-editor">
      <div className="wf-crumb">
        <button type="button" onClick={() => navigate('/workflows')}>Workflows</button>
        <span aria-hidden="true">/</span>
        <span>{name || 'New workflow'}</span>
      </div>

      <header className="page-header wf-heading">
        <div className="wf-editor-title">
          <h1>{name || 'New workflow'}</h1>
          {!loading && !loadError && (
            <span className="wf-version" role="status">
              {saving ? 'Saving…' : dirty ? 'Unsaved changes' : latest ? `Changes saved · v${latest.version}` : 'Local draft'}
            </span>
          )}
        </div>
        <div className="wf-row-actions">
          <Button className="wf-authoring" size="small" variant="outlined" disabled={loading || !!loadError || saving || (!!latest && !dirty)} onClick={() => void sendSave()}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
          <Button
            size="small"
            variant="contained"
            disabled={!latest || dirty || saving || loading}
            onClick={() => workflowId && latest && navigate(launchPath(workflowId, latest.id))}
          >Prepare run</Button>
        </div>
      </header>
      <p className="wf-narrow-note muted">Graph preview is read-only. Use a wider screen to edit the workflow.</p>

      {loading && <div role="status" className="panel wf-state">Loading the editor…</div>}
      {loadError && <div role="alert" className="panel wf-state"><p>{loadError}</p><Button variant="outlined" onClick={() => setLoadCount((count) => count + 1)}>Try again</Button></div>}

      {message && (
        <div className="panel wf-diagnostics" role="alert" ref={diagnostics} tabIndex={-1}>
          <strong>{message}</strong>
          {errors.length > 0 && (
            <ul>
              {errors.map((item, index) => {
                const node = nodes.find((candidate) => candidate.id === diagnosticNode(item, nodes))
                return <li key={`${item.path}:${index}`}>{node ? `${node.data.title || 'Block'}: ` : ''}{item.message}</li>
              })}
            </ul>
          )}
          {hasConflict && workflowId && (
            <a href={`/workflows/${encodeURIComponent(workflowId)}/edit`} target="_blank" rel="noopener">
              Review the latest version in a new tab
            </a>
          )}
          {correlationId && (
            <Button size="small" variant="text" onClick={() => {
              void navigator.clipboard?.writeText(correlationId).then(() => setCopied(true)).catch(() => {})
            }}>{copied ? 'Diagnostics ID copied' : `Copy diagnostics ID: ${correlationId}`}</Button>
          )}
        </div>
      )}

      {!loading && !loadError && (
        <>
          {nodes.length > 0 && (
            <section className="panel wf-state wf-graph-preview" aria-label="Workflow blocks">
              <ul>
                {nodes.map(({ id, data }) => (
                  <li key={id}><strong>{data.title || 'Unnamed block'}</strong><small className="muted">{data.operation?.title ?? 'Unavailable operation'}</small></li>
                ))}
              </ul>
            </section>
          )}
          {workflowId === undefined && (
            <Field label="Workflow name" error={fieldDiagnostic(errors, 'name')}>
              <input value={name} disabled={saving} onChange={(event) => {
                setName(event.target.value)
                setErrors((currentErrors) => currentErrors.filter((item) => item.path !== 'name'))
                markDirty()
              }} placeholder="e.g. Order preparation" aria-invalid={errors.some((item) => item.path === 'name')} />
            </Field>
          )}
          <div className="wf-editor-layout">
            <aside className="panel wf-palette" aria-label="Operations">
              <h2>Operations</h2>
              {imageEnabled && <Field label="Input kind">
                <select value={kind} disabled={saving || nodes.length > 0 || !!latest} onChange={(event) => {
                  setKind(event.target.value === 'IMAGE' ? 'IMAGE' : 'CSV')
                  setSelected(null)
                }}>
                  <option value="CSV">CSV</option><option value="IMAGE">IMAGE</option>
                </select>
              </Field>}
              <small className="muted wf-caption">{kind === 'CSV' ? 'CSV core' : 'Image operations'}</small>
              {visibleOperations.map((operation) => {
                const Icon = operationIcons.get(operation.code) ?? Workflow
                return (
                  <Button key={operation.id} size="small" variant="outlined" disabled={saving || nodes.length >= 30}
                    onClick={() => addBlock(operation)} aria-label={`Add ${operation.title} block`}
                    startIcon={<Icon size={16} aria-hidden="true" />}>
                    {operation.title}
                  </Button>
                )
              })}
              {visibleOperations.length === 0 && <p className="muted">No {kind} operations are available.</p>}
            </aside>

            <section className="panel wf-canvas" aria-label="Workflow graph">
              <div className="wf-canvas-header">
                <span>Sequential workflow</span>
                <span className="wf-version">{nodes.length} / 30 blocks</span>
              </div>
              <ReactFlow<Block, Edge>
                nodes={displayNodes}
                edges={displayEdges}
                nodeTypes={nodeTypes}
                onNodesChange={changeNodes}
                onEdgesChange={changeEdges}
                onConnect={connect}
                onNodeClick={(_, node) => { setSelected(node.id); setChosenTarget('') }}
                onEdgeClick={() => setSelected(null)}
                onPaneClick={() => setSelected(null)}
                nodesDraggable={!saving}
                nodesConnectable={!saving}
                snapToGrid
                snapGrid={[8, 8]}
                className="dark"
                minZoom={0.25}
                fitView
                fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
              >
                <Background gap={24} size={1} />
                <Controls position="bottom-left" showInteractive={false} />
              </ReactFlow>
              {nodes.length === 0 && <p className="wf-canvas-empty muted">Add an operation to start your workflow.</p>}
              <div className="wf-canvas-note muted">Choose the input file when you prepare a run.</div>
            </section>

            <aside className="panel wf-inspector" aria-label="Block settings">
              {current ? (
                <>
                  <h2>{current.data.title || 'Block settings'}</h2>
                  <small className="muted wf-caption">Operation · {current.data.operation?.title ?? 'Unavailable'}</small>
                  <Field label="Display name" error={fieldDiagnostic(selectedErrors, 'title')}>
                    <input
                      disabled={saving}
                      value={current.data.title}
                      aria-invalid={Boolean(fieldDiagnostic(selectedErrors, 'title'))}
                      onChange={(event) => {
                        const title = event.target.value
                        updateBlock(current.id, (node) => ({ ...node, data: { ...node.data, title } }))
                      }}
                    />
                  </Field>
                  <BlockParameters
                    node={current}
                    errors={selectedErrors}
                    disabled={saving}
                    update={(key, value) => updateBlock(current.id, (node) => {
                      const parameters = { ...node.data.parameters, [key]: value }
                      if (node.data.operation?.input_kind === 'IMAGE' && key === 'format') {
                        if (value === 'PNG') delete parameters.quality
                        else if (value === 'JPEG' && parameters.quality == null) parameters.quality = 85
                      }
                      return { ...node, data: { ...node.data, parameters } }
                    })}
                  />
                  <div className="wf-inspector-actions">
                    {outgoing ? (
                      <Button size="small" variant="outlined" disabled={saving} onClick={() => removeConnection(outgoing.id)}>
                        Remove connection
                      </Button>
                    ) : nodes.length > 1 && (
                      <div className="wf-connect">
                        <Field label="Connect to">
                          <select value={chosenTarget} onChange={selectTarget} disabled={saving}>
                            <option value="">Select block</option>
                            {nodes.filter((node) => node.id !== current.id).map((node) => (
                              <option key={node.id} value={node.id}>{node.data.title || 'Unnamed block'}</option>
                            ))}
                          </select>
                        </Field>
                        <Button size="small" variant="outlined" disabled={!chosenTarget || saving}
                          onClick={() => connect({ source: current.id, target: chosenTarget })}>Connect</Button>
                      </div>
                    )}
                    <Button size="small" variant="outlined" disabled={saving} onClick={() => removeBlock(current.id)}>Delete block</Button>
                  </div>
                </>
              ) : selectedEdge ? (
                <>
                  <h2>Connection</h2>
                  <Button size="small" variant="outlined" disabled={saving}
                    onClick={() => removeConnection(selectedEdge.id)}>Remove connection</Button>
                </>
              ) : (
                <>
                  <h2>Block settings</h2>
                  <p className="muted">Select a block to configure its operation.</p>
                </>
              )}
            </aside>
          </div>
        </>
      )}

      <Dialog open={leaveTo !== null} onClose={() => setLeaveTo(null)} aria-labelledby="wf-discard-dialog">
        <DialogTitle id="wf-discard-dialog">Discard unsaved changes?</DialogTitle>
        <DialogContent>Leaving the editor will discard this draft.</DialogContent>
        <DialogActions className="wf-dialog">
          <Button autoFocus onClick={() => setLeaveTo(null)}>Stay</Button>
          <Button onClick={() => {
            if (!leaveTo) return
            dirtyRef.current = false
            setLeaveTo(null)
            if (leaveTo.resume) leaveTo.resume()
            else navigate(leaveTo.path)
          }}>Discard draft</Button>
        </DialogActions>
      </Dialog>
    </section>
  )
}
