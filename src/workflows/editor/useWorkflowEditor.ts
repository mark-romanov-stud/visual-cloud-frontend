import { EdgeChangeset, NodeChangeset, type Connection, type Edge, type OnEdgesChange, type OnNodesChange } from '@xyflow/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { InputKind } from '../../contracts/capabilities'
import { getOperations, getWorkflow, getWorkflowVersion, launchPath, type Operation, type SaveResponse, workflowInputKind } from '../api'
import { connectionError, defaultsFor, edgeId, fromCanonical, supportsOperation, type Block, type Diagnostic } from '../graph'
import { diagnosticNode, errorText } from './diagnostics'
import { useDirtyNavigation } from './useDirtyNavigation'
import { useWorkflowSave } from './useWorkflowSave'
import type { WorkflowEditorProps } from './types'

export function useWorkflowEditor({ workflowId, navigate, capabilities, initialDraft }: WorkflowEditorProps) {
  const [kind, setKind] = useState<InputKind>(initialDraft && capabilities.kinds.includes(initialDraft.kind) ? initialDraft.kind : 'CSV')
  const imageEnabled = capabilities.kinds.includes('IMAGE')
  const [operations, setOperations] = useState<Operation[]>([])
  const [knownOperations, setKnownOperations] = useState(new Map<string, Operation>())
  const [nodes, setNodes] = useState<Block[]>([])
  const [edges, setEdges] = useState<Edge[]>([])
  const [name, setName] = useState(initialDraft?.name ?? '')
  const [latest, setLatest] = useState<{ id: string; version: number } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [chosenTarget, setChosenTarget] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [loadCount, setLoadCount] = useState(0)
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<Diagnostic[]>([])
  const [hasConflict, setHasConflict] = useState(false)
  const [correlationId, setCorrelationId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const diagnostics = useRef<HTMLDivElement>(null)
  const navigation = useDirtyNavigation(navigate, Boolean(initialDraft))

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
        if (workflow) setName(workflow.name)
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

  function markDirty() {
    navigation.markDirty()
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
    navigation.clearDirty()
    navigate(launchPath(response.workflow.id, response.version.id))
  }

  const { saving, sendSave } = useWorkflowSave({
    workflowId, latest, name, nodes, edges, loading,
    showErrors, setMessage, onSaved: openRun,
    clearSaveFeedback: () => {
      setErrors([])
      setMessage('')
      setHasConflict(false)
      setCorrelationId(null)
    },
    saveApiFailure: (error) => {
      setHasConflict(error.code === 'VERSION_CONFLICT')
      setCorrelationId(error.correlationId ?? null)
    },
  })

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

  function changeName(next: string) {
    setName(next)
    setErrors((currentErrors) => currentErrors.filter((item) => item.path !== 'name'))
    markDirty()
  }

  function changeKind(next: InputKind) {
    setKind(next)
    setSelected(null)
  }

  function selectBlock(id: string) {
    setSelected(id)
    setChosenTarget('')
  }

  function changeParameter(currentId: string, key: string, value: unknown) {
    updateBlock(currentId, (node) => {
      const parameters = { ...node.data.parameters, [key]: value }
      if (node.data.operation?.input_kind === 'IMAGE' && key === 'format') {
        if (value === 'PNG') delete parameters.quality
        else if (value === 'JPEG' && parameters.quality == null) parameters.quality = 85
      }
      return { ...node, data: { ...node.data, parameters } }
    })
  }

  function copyDiagnostics() {
    if (!correlationId) return
    void navigator.clipboard?.writeText(correlationId).then(() => setCopied(true)).catch(() => {})
  }

  return {
    kind, imageEnabled, visibleOperations, nodes, name, latest, saving, loading, loadError,
    dirty: navigation.dirty, message, errors, hasConflict, correlationId, copied, diagnostics,
    displayNodes, displayEdges, current, selectedEdge, selectedErrors, outgoing, chosenTarget,
    addBlock, connect, changeNodes, changeEdges, changeName, changeKind, selectBlock,
    clearSelection: () => setSelected(null),
    selectTarget: setChosenTarget,
    changeBlockTitle: (id: string, title: string) => updateBlock(id, (node) => ({ ...node, data: { ...node.data, title } })),
    changeParameter, removeBlock, removeConnection, sendSave, copyDiagnostics,
    retryLoad: () => setLoadCount((count) => count + 1),
    leaveRequested: navigation.leaveTo !== null,
    stay: navigation.stay,
    discardDraft: navigation.discardDraft,
  }
}
