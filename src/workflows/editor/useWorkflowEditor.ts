import { EdgeChangeset, NodeChangeset, type Connection, type Edge, type OnEdgesChange, type OnNodesChange } from '@xyflow/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { readJournal } from '../../shared/recovery/journal'
import { decodeSaveIntent } from './save-intent'
import type { InputKind } from '../../contracts/capabilities'
import { getOperations, getWorkflow, getWorkflowVersion, type Operation, type SaveResponse, workflowInputKind } from '../api'
import { canOpenWorkflow } from '../library-model'
import { connectionError, edgeId, fromCanonical, supportsOperation, type Block, type Diagnostic } from '../graph'
import { diagnosticNode, errorText } from './diagnostics'
import { clearEditorDraft, readEditorDraft, rememberEditorDraft } from './draft-recovery'
import { useDirtyNavigation } from './useDirtyNavigation'
import { useWorkflowSave } from './useWorkflowSave'
import type { WorkflowEditorProps } from './types'
import { appendBlock, loadDraft, moveDraftBlock, newDraft, orderedBlocks, removeDraftBlocks, replaceDraftFormat, selectDraftBlock, MAX_BLOCKS } from './draft-model'
import { retryAfterMessage, useRetryAfter } from '../../shared/recovery/retry-after'
import { retryAfterSeconds } from '../../auth/mail-validation'

export function useWorkflowEditor({ ownerId, workflowId, navigate, capabilities, initialDraft }: WorkflowEditorProps) {
  const imageEnabled = capabilities.kinds.includes('IMAGE')
  const [recovered] = useState(() => readEditorDraft(ownerId, workflowId))
  const [initialReceipt] = useState(() => readJournal(ownerId, 'workflow-save', workflowId ?? 'new', decodeSaveIntent))
  const keepRecovered = useRef(Boolean(recovered))
  const hydrateReceipt = useRef(!recovered && initialReceipt.kind === 'pending')
  const [draft, setDraft] = useState(() => recovered?.draft ?? newDraft(initialDraft?.name ?? '',
    initialDraft && capabilities.kinds.includes(initialDraft.kind) ? initialDraft.kind : 'CSV'))
  const [savedName, setSavedName] = useState(recovered?.savedName)
  const [recoveryNotice, setRecoveryNotice] = useState(recovered?.notice ?? '')
  const { kind, nodes, edges, name, latest, selected } = draft
  const [operations, setOperations] = useState<Operation[]>([])
  const [knownOperations, setKnownOperations] = useState(new Map<string, Operation>())
  const [pendingKind, setPendingKind] = useState<InputKind | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [loadCount, setLoadCount] = useState(0)
  const loadRetry = useRetryAfter(retryAfterSeconds)
  const pauseLoadRetry = loadRetry.pause
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<Diagnostic[]>([])
  const [hasConflict, setHasConflict] = useState(false)
  const [correlationId, setCorrelationId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const diagnostics = useRef<HTMLDivElement>(null)
  const navigation = useDirtyNavigation(navigate, Boolean(recovered || initialDraft || initialReceipt.kind === 'pending'), () => clearEditorDraft(ownerId, workflowId))

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setLoadError('')
      try {
        const workflow = workflowId ? await getWorkflow(workflowId, controller.signal) : null
        if (controller.signal.aborted) return
        if (workflow && workflowId && !canOpenWorkflow(workflow, workflowId)) {
          setLoadError(workflow.id === workflowId ? 'Restore this archived workflow before editing.' : 'This workflow is unavailable.')
          return
        }
        const catalog = (await Promise.all([getOperations(controller.signal), ...(imageEnabled ? [getOperations(controller.signal, 'IMAGE')] : [])])).flat()
        const version = workflow?.latest_version
          ? await getWorkflowVersion(workflow.latest_version.id, controller.signal)
          : null
        if (controller.signal.aborted) return
        if (version && version.workflow_id !== workflowId) throw new Error('Invalid workflow ownership.')
        const inputKind = version ? workflowInputKind(version) : null
        if (version && (!inputKind || (inputKind === 'IMAGE' && !imageEnabled))) {
          setLoadError('The saved workflow requires an input type that is not available in this session.')
          return
        }
        const allOperations = new Map([...catalog, ...(version?.operations ?? [])].map((operation) => [operation.id, operation]))
        setKnownOperations(allOperations)
        setOperations(catalog.filter(supportsOperation))
        if (hydrateReceipt.current && initialReceipt.kind === 'pending') {
          const { content, workflowId: intentId } = initialReceipt.value
          if (intentId !== (workflowId ?? null)) throw new Error('Pending workflow owner mismatch.')
          // On browser reload there is no memory draft. Restore the exact graph
          // submitted in the durable receipt, never the older canonical graph.
          const graph = fromCanonical({
            nodes: content.graph.nodes.map(node => ({ ...node, id: node.client_id })),
            edges: content.graph.edges.map(edge => ({ source_node_id: edge.source_client_id, target_node_id: edge.target_client_id })),
          }, allOperations)
          const ordered = orderedBlocks(graph.nodes, graph.edges)
          const pendingKind = ordered?.[0]?.data.operation?.input_kind
          if (!ordered || (pendingKind !== 'CSV' && pendingKind !== 'IMAGE') || (pendingKind === 'IMAGE' && !imageEnabled)) {
            setLoadError('The previous save record could not be restored in this session.')
            return
          }
          const pendingBase = 'base_version_id' in content ? { id: content.base_version_id,
            version: version?.id === content.base_version_id ? version.version : Math.max(1, (version?.version ?? 2) - 1) } : null
          setDraft(previous => loadDraft(previous, 'name' in content ? content.name : workflow?.name ?? previous.name, pendingKind, graph, pendingBase) ?? previous)
          setRecoveryNotice('An earlier save is awaiting confirmation. The original submitted graph was restored; select Save or Create to confirm its outcome.')
        } else if (workflow) {
          const graph = version ? fromCanonical(version.graph, allOperations) : { nodes: [], edges: [] }
          if (!orderedBlocks(graph.nodes, graph.edges)) {
            setLoadError('The saved workflow is not a single sequential chain.')
            return
          }
          if (!keepRecovered.current) setDraft(previous => loadDraft(previous, workflow.name, inputKind ?? previous.kind, graph, version) ?? previous)
          else if (recovered?.draft.kind === 'IMAGE' && !imageEnabled) {
            setLoadError('Your unsaved changes require an input type that is not available in this session.')
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(errorText(error, 'The editor could not be loaded.') + retryAfterMessage(pauseLoadRetry(error)))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [loadCount, workflowId, imageEnabled, recovered, initialReceipt, pauseLoadRetry])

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
      setDraft(previous => selectDraftBlock(previous, firstNode))
    }
    window.requestAnimationFrame(() => diagnostics.current?.focus())
  }

  function addBlock(operation: Operation) {
    if (nodes.length >= MAX_BLOCKS || saving || operation.input_kind !== kind) return
    const id = crypto.randomUUID()
    setDraft(previous => appendBlock(previous, operation, id))
    markDirty()
  }

  function connect({ source, target }: Pick<Connection, 'source' | 'target'>) {
    if (saving || edges.some(edge => edge.source === source && edge.target === target)) return
    setMessage(connectionError(nodes, edges, source, target) ??
      'Connections follow the step order. Move a block instead.')
  }

  const changeNodes: OnNodesChange<Block> = (changes) => {
    const relevant = new NodeChangeset<Block>(changes.toArray().filter(change =>
      change.type !== 'add' && change.type !== 'replace' &&
      (!saving || (change.type !== 'position' && change.type !== 'remove'))))
    const removed = new Set(relevant.getByType('remove').map(change => change.id))
    const withoutRemoval = new NodeChangeset<Block>(relevant.toArray().filter(change => change.type !== 'remove'))
    const nextSelected = relevant.getByType('select').find(change => change.selected)
    setDraft(previous => {
      const updated = { ...previous, nodes: withoutRemoval.applyTo(previous.nodes) }
      const next = removed.size ? removeDraftBlocks(updated, removed) : updated
      if (nextSelected && !removed.has(nextSelected.id)) return selectDraftBlock(next, nextSelected.id)
      if (relevant.getByType('select').some(change => change.id === next.selected && !change.selected)) {
        return selectDraftBlock(next, null)
      }
      return next
    })
    if (removed.size) setErrors(current => current.filter(item => !item.node_client_id || !removed.has(item.node_client_id)))
    if (removed.size || relevant.getByType('position').some(change => change.position)) markDirty()
  }

  const changeEdges: OnEdgesChange<Edge> = (changes) => {
    const selection = new EdgeChangeset<Edge>(changes.toArray().filter(change => change.type === 'select'))
    if (changes.getByType('remove').length) setMessage('Connections follow the step order. Delete or move a block instead.')
    setDraft(previous => {
      const edges = selection.applyTo(previous.edges)
      return selection.getByType('select').some(change => change.selected)
        ? selectDraftBlock({ ...previous, edges }, null) : { ...previous, edges }
    })
  }

  function updateBlock(nodeId: string, updater: (node: Block) => Block) {
    if (saving) return
    setDraft(previous => ({ ...previous, nodes: previous.nodes.map(node => node.id === nodeId ? updater(node) : node) }))
    setErrors(current => current.filter(item => diagnosticNode(item, nodes) !== nodeId))
    markDirty()
  }

  function removeBlock(nodeId: string) {
    if (saving) return
    setDraft(previous => removeDraftBlocks(previous, new Set([nodeId])))
    setErrors(current => current.filter(item => item.node_client_id !== nodeId))
    markDirty()
  }

  function moveBlock(nodeId: string, direction: -1 | 1) {
    if (saving || moveDraftBlock(draft, nodeId, direction) === draft) return
    setDraft(previous => moveDraftBlock(previous, nodeId, direction))
    setErrors([])
    markDirty()
  }

  function finishSave(response: SaveResponse, changed: boolean) {
    if (changed) {
      const next = { ...draft, latest: response.version }
      const notice = `Earlier save confirmed as v${response.version.version}. Your subsequent graph edits have been retained. Save again to publish a new version.`
      if (!workflowId) {
        // The confirmed create owns the subsequent edits. Transfer them to the real edit route.
        rememberEditorDraft(ownerId, response.workflow.id, { draft: next,
          savedName: draft.name.trim() === response.workflow.name ? undefined : response.workflow.name, notice })
        clearEditorDraft(ownerId, workflowId)
        navigation.clearDirty()
        navigate(`/workflows/${encodeURIComponent(response.workflow.id)}/edit`)
      } else {
        setDraft(next)
        navigation.markDirty()
        setRecoveryNotice(notice)
      }
      return
    }
    const graph = fromCanonical(response.graph, knownOperations)
    setDraft(previous => loadDraft(previous, response.workflow.name, previous.kind, graph, response.version) ?? previous)
    clearEditorDraft(ownerId, workflowId)
    navigation.clearDirty()
    navigate('/workflows')
  }

  function refreshLatest() {
    if (loadRetry.isBlocked()) return
    keepRecovered.current = false
    hydrateReceipt.current = false
    clearEditorDraft(ownerId, workflowId)
    navigation.clearDirty()
    setHasConflict(false)
    setMessage('')
    setErrors([])
    setRecoveryNotice('')
    setSavedName(undefined)
    setLoadCount(count => count + 1)
  }

  function acceptSavedName() {
    if (savedName === undefined) return
    setDraft(previous => ({ ...previous, name: savedName }))
    setSavedName(undefined)
  }

  const { saving, checkingSave, saveRetryBlocked, needsRecovery, receiptKey, sendSave } = useWorkflowSave({
    ownerId, initialReceipt, recoveredDraft: Boolean(recovered), recoveredKey: recovered?.pendingKey,
    onReceipt: key => rememberEditorDraft(ownerId, workflowId, { draft, savedName, notice: recoveryNotice, pendingKey: key }),
    workflowId, latest, name, nodes, edges, loading: loading || Boolean(loadError),
    showErrors, setMessage, onSaved: finishSave,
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

  // Commit dirty data and its specific receipt association before session invalidation.
  useLayoutEffect(() => {
    if (navigation.dirty && !loading && !loadError) rememberEditorDraft(ownerId, workflowId, { draft, savedName, notice: recoveryNotice, pendingKey: receiptKey })
  }, [navigation.dirty, ownerId, workflowId, draft, savedName, recoveryNotice, loading, loadError, receiptKey])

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
  const ordered = orderedBlocks(nodes, edges) ?? []

  function changeName(next: string) {
    setDraft(previous => ({ ...previous, name: next }))
    setErrors((currentErrors) => currentErrors.filter((item) => item.path !== 'name'))
    markDirty()
  }

  function changeKind(next: InputKind) {
    if (saving || next === kind || !capabilities.kinds.includes(next)) return
    if (nodes.length > 0) {
      setPendingKind(next)
      return
    }
    setDraft(previous => replaceDraftFormat(previous, next))
    markDirty()
  }

  function confirmKind() {
    if (!pendingKind || saving) return
    setDraft(previous => replaceDraftFormat(previous, pendingKind))
    setPendingKind(null)
    setErrors([])
    markDirty()
  }

  function selectBlock(id: string) {
    setDraft(previous => selectDraftBlock(previous, id))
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
    kind, imageEnabled, visibleOperations, nodes, name, latest, saving, checkingSave, saveRetryBlocked, loading, loadError, loadRetryBlocked: loadRetry.blocked,
    dirty: navigation.dirty, needsRecovery, message, recoveryNotice, savedName, acceptSavedName, refreshLatest, errors, hasConflict, correlationId, copied, diagnostics,
    displayNodes, displayEdges, current, selectedEdge, selectedErrors, ordered, pendingKind,
    addBlock, connect, changeNodes, changeEdges, changeName, changeKind, selectBlock,
    clearSelection: () => setDraft(previous => selectDraftBlock(previous, null)),
    confirmKind, cancelKind: () => setPendingKind(null),
    changeBlockTitle: (id: string, title: string) => updateBlock(id, (node) => ({ ...node, data: { ...node.data, title } })),
    changeParameter, removeBlock, moveBlock, sendSave, copyDiagnostics,
    retryLoad: () => { if (!loadRetry.isBlocked()) setLoadCount((count) => count + 1) },
    leaveRequested: navigation.leaveTo !== null,
    stay: navigation.stay,
    discardDraft: navigation.discardDraft,
  }
}
