import { useEffect, useId, useRef, useState } from 'react';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { ApiError, isMock } from '../api';
import { fileAccept, validFileExtension, imageDescription, type InputCapabilities, type InputKind } from '../contracts/capabilities';
import { getWorkflow, getWorkflowVersion, workflowInputKind } from '../workflows/api';
import type { WorkflowVersion } from '../workflows/api';
import {
  findRun, findUpload, forecastCost, postRun, priorities, requestForecast, uploadInput,
} from './api';
import type {
  Alternative, Forecast, Priority, RunIntent, UploadedFile, UploadIntent,
} from './api';
import { takeLaunchFile } from './file-picker';
import { AdvancedInputPreview } from './advanced-input-preview';
import './launch.css';

interface LaunchProps {
  workflowId: string;
  versionId: string;
  navigate: (path: string) => void;
  openAcceptedRun: (id: string) => void;
  capabilities: InputCapabilities;
}

interface Problem {
  message: string;
  correlationId?: string;
}

type Recovery = 'lookup' | 'send';

type WorkflowInfo =
  | { kind: 'loading' }
  | { kind: 'failed'; problem: Problem }
  | { kind: 'loaded'; name: string; version: WorkflowVersion; inputKind: InputKind };

type UploadState =
  | { kind: 'empty' }
  | { kind: 'uploading'; intent: UploadIntent; percent: number | null }
  | { kind: 'checking' | 'looking-up'; intent: UploadIntent }
  | { kind: 'failed'; intent: UploadIntent; problem: Problem; recovery?: Recovery }
  | { kind: 'ready'; file: UploadedFile };

type ForecastState =
  | { kind: 'empty' | 'loading' }
  | { kind: 'failed'; problem: Problem }
  | { kind: 'ready'; forecast: Forecast };

type RunState =
  | { kind: 'idle' }
  | { kind: 'sending' | 'looking-up' }
  | { kind: 'uncertain'; intent: RunIntent; recovery: Recovery; problem: Problem }
  | { kind: 'failed'; problem: Problem };

function fileLimitLabel(bytes: number) {
  const mib = bytes / (1024 * 1024);
  return Number.isInteger(mib) ? `${mib} MiB (${bytes.toLocaleString('en-US')} bytes)` : `${bytes.toLocaleString('en-US')} bytes`;
}

const imageErrors: Record<string, string> = {
  UPLOAD_TOO_LARGE: 'The file exceeds the maximum upload size.',
  UNSUPPORTED_FILE_TYPE: 'Choose a supported file format.',
  IMAGE_INVALID: 'The service could not decode this image. Choose a valid static PNG or JPEG.',
  IMAGE_ANIMATION_UNSUPPORTED: 'Animated images are not supported. Choose a static PNG or JPEG.',
  IMAGE_PIXEL_LIMIT_EXCEEDED: 'The decoded image exceeds the maximum pixel limit.',
  INPUT_KIND_MISMATCH: 'The selected file type does not match the first workflow operation.',
};

const priorityLabels: Record<Priority, string> = {
  BALANCED: 'Balanced · Recommended',
  FASTEST: 'Fastest predicted',
  CHEAPEST: 'Cheapest predicted',
};

function apiProblem(error: unknown, fallback: string): Problem {
  if (!(error instanceof ApiError)) return { message: fallback };
  const fieldMessage = error.status === 422 ? error.fieldErrors[0]?.message : undefined;
  return {
    message: fieldMessage || imageErrors[error.code] || error.message || fallback,
    correlationId: error.correlationId || undefined,
  };
}

function ambiguous(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status === 0 || error.status === 408 || error.status >= 500;
}

function eligibleAfter(expiry: number | null, time: number): boolean {
  return expiry === null || expiry > time;
}

function versionSteps(version: WorkflowVersion) {
  const incoming = new Set(version.graph.edges.map((edge) => edge.target_node_id));
  const successors = new Map(version.graph.edges.map((edge) => [edge.source_node_id, edge.target_node_id]));
  const byId = new Map(version.graph.nodes.map((node) => [node.id, node]));
  const ordered = new Map<string, string>();
  let node = version.graph.nodes.find(({ id }) => !incoming.has(id));
  while (node && !ordered.has(node.id)) {
    ordered.set(node.id, node.title);
    const next = successors.get(node.id);
    node = next === undefined ? undefined : byId.get(next);
  }
  for (const remaining of version.graph.nodes) ordered.set(remaining.id, remaining.title);
  return [...ordered.entries()];
}

function estimates(alternative: Alternative, currency: string): string {
  const duration = alternative.duration === null ? 'Time unavailable' : `≈ ${alternative.duration / 1000} s`;
  const cost = alternative.cost === null ? 'Cost unavailable' : `≈ ${forecastCost(alternative.cost, currency)}`;
  return `${duration} · ${cost}`;
}

function blockingMessage(alternative: Alternative): string {
  if (alternative.reason === 'NO_ELIGIBLE_RUNTIME') return 'No eligible runtime for this input and priority.';
  if (alternative.reason === 'FORECAST_UNAVAILABLE') return 'Forecast unavailable for this input and priority.';
  return 'This priority cannot run with the selected file.';
}

function ErrorMessage({ problem }: { problem: Problem }) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const id = problem.correlationId;
  return (
    <div className="launch-error" role="alert">
      <span>{problem.message}</span>
      {id && (
        <div className="launch-correlation">
          <code>{id}</code>
          <button type="button" className="launch-link" onClick={() => {
            if (navigator.clipboard) {
              void navigator.clipboard.writeText(id).then(() => setCopiedId(id), () => setCopiedId(null));
            }
          }}>{copiedId === id ? 'Copied' : 'Copy ID'}</button>
        </div>
      )}
    </div>
  );
}

export function Launch(props: LaunchProps) {
  return <LaunchScreen key={`${props.workflowId}/${props.versionId}`} {...props} />;
}

function LaunchScreen({ workflowId, versionId, navigate, openAcceptedRun, capabilities }: LaunchProps) {
  const [workflow, setWorkflow] = useState<WorkflowInfo>({ kind: 'loading' });
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const [upload, setUpload] = useState<UploadState>({ kind: 'empty' });
  const [forecast, setForecast] = useState<ForecastState>({ kind: 'empty' });
  const [run, setRun] = useState<RunState>({ kind: 'idle' });
  const [priority, setPriority] = useState<Priority>('BALANCED');
  const [notice, setNotice] = useState('');
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [clock, setClock] = useState(Date.now);
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadController = useRef<AbortController | null>(null);
  const forecastController = useRef<AbortController | null>(null);
  const runController = useRef<AbortController | null>(null);
  const priorityId = useId();
  const inputId = useId();

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getWorkflow(workflowId, controller.signal),
      getWorkflowVersion(versionId, controller.signal),
    ]).then(([process, version]) => {
      if (controller.signal.aborted) return;
      if (process.id !== workflowId || version.id !== versionId || version.workflow_id !== workflowId) {
        setWorkflow({ kind: 'failed', problem: { message: 'This saved workflow is unavailable.' } });
        return;
      }
      const inputKind = workflowInputKind(version);
      if (!inputKind || !capabilities.kinds.includes(inputKind)) {
        setWorkflow({ kind: 'failed', problem: { message: 'This saved workflow requires an input type that is not available in this session.' } });
        return;
      }
      setWorkflow({ kind: 'loaded', name: process.name, version, inputKind });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setWorkflow({ kind: 'failed', problem: apiProblem(error, 'Could not open the saved workflow.') });
      }
    });
    return () => controller.abort();
  }, [lookupAttempt, versionId, workflowId, capabilities]);

  useEffect(() => () => {
    uploadController.current?.abort();
    forecastController.current?.abort();
    runController.current?.abort();
  }, []);

  const fileExpiry = upload.kind === 'ready' ? upload.file.expiresAt : null;
  const forecastExpiry = forecast.kind === 'ready' ? forecast.forecast.expiresAt : null;
  useEffect(() => {
    const next = [forecastExpiry, fileExpiry]
      .filter((deadline): deadline is number => deadline !== null && deadline > clock);
    if (next.length === 0) return;
    const timeout = window.setTimeout(() => setClock(Date.now()), Math.min(
      Math.min(...next) - Date.now() + 1,
      2_147_483_647,
    ));
    return () => window.clearTimeout(timeout);
  }, [clock, fileExpiry, forecastExpiry]);

  async function refreshForecast(file: UploadedFile) {
    forecastController.current?.abort();
    const controller = new AbortController();
    forecastController.current = controller;
    setForecast({ kind: 'loading' });
    try {
      const result = await requestForecast(versionId, file.id, controller.signal);
      if (!controller.signal.aborted) {
        setClock(Date.now());
        setForecast({ kind: 'ready', forecast: result });
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setForecast({ kind: 'failed', problem: apiProblem(error, 'Could not load workflow estimates.') });
      }
    }
  }

  async function transfer(intent: UploadIntent, mode: Recovery) {
    uploadController.current?.abort();
    const controller = new AbortController();
    uploadController.current = controller;
    const { signal } = controller;
    const complete = (file: UploadedFile) => {
      if (signal.aborted) return;
      setClock(Date.now());
      setUpload({ kind: 'ready', file });
      if (eligibleAfter(file.expiresAt, Date.now())) void refreshForecast(file);
    };
    const lookup = async () => {
      if (signal.aborted) return;
      setUpload({ kind: 'looking-up', intent });
      try {
        complete(await findUpload(intent, signal));
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) {
          setUpload({
            kind: 'failed', intent, recovery: 'send',
            problem: { message: 'Upload was not confirmed. Retry this upload to continue.' },
          });
        } else {
          setUpload({
            kind: 'failed', intent, recovery: 'lookup',
            problem: apiProblem(error, 'Upload confirmation is unavailable. Check again before retrying.'),
          });
        }
      }
    };
    if (mode === 'lookup') {
      await lookup();
      return;
    }
    setUpload({ kind: 'uploading', intent, percent: null });
    try {
      complete(await uploadInput(intent, signal, (sent, total) => {
        if (signal.aborted) return;
        if (total !== null && total > 0 && sent >= total) setUpload({ kind: 'checking', intent });
        else setUpload({
          kind: 'uploading', intent,
          percent: total !== null && total > 0 ? Math.floor(sent * 100 / total) : null,
        });
      }));
    } catch (error) {
      if (signal.aborted) return;
      if (ambiguous(error)) await lookup();
      else setUpload({ kind: 'failed', intent, problem: apiProblem(error, intent.kind === 'IMAGE' ? 'The image could not be uploaded.' : 'The CSV could not be uploaded.') });
    }
  }

  function chooseFile(file: File) {
    if (workflow.kind !== 'loaded') return;
    const kind = workflow.inputKind;
    uploadController.current?.abort();
    forecastController.current?.abort();
    setRun({ kind: 'idle' });
    setNotice('');
    setForecast({ kind: 'empty' });
    const intent = { key: crypto.randomUUID(), file, kind };
    if (!validFileExtension(file.name, kind, capabilities.imageFormats) || file.size > capabilities.maxUploadBytes) {
      setUpload({
        kind: 'failed', intent,
        problem: { message: file.size > capabilities.maxUploadBytes
          ? `Choose ${kind === 'CSV' ? 'a CSV' : 'an image'} up to ${fileLimitLabel(capabilities.maxUploadBytes)}, inclusive.`
          : kind === 'CSV' ? 'Choose a file with the .csv extension.'
            : `This workflow requires a ${capabilities.imageFormats.join(' or ')} image.` },
      });
      return;
    }
    void transfer(intent, 'send');
  }

  // Files picked on the list stay in memory until the matching saved version opens.
  useEffect(() => {
    if (workflow.kind !== 'loaded') return;
    const file = takeLaunchFile(workflowId, versionId);
    if (file) chooseFile(file);
  }, [workflow, workflowId, versionId]);

  async function launch(intent: RunIntent, mode: Recovery) {
    if (runController.current) return;
    const controller = new AbortController();
    runController.current = controller;
    const { signal } = controller;
    const complete = (runId: string) => {
      if (!signal.aborted) navigate(`/runs/${encodeURIComponent(runId)}`);
    };
    const lookup = async () => {
      if (signal.aborted) return;
      setRun({ kind: 'looking-up' });
      try {
        complete(await findRun(intent, signal));
      } catch (error) {
        if (signal.aborted) return;
        const missing = error instanceof ApiError && error.status === 404;
        setRun({
          kind: 'uncertain', intent, recovery: missing ? 'send' : 'lookup',
          problem: missing
            ? { message: 'Run was not confirmed. Retry the same request to continue.' }
            : apiProblem(error, 'Run confirmation is unavailable. Check again before retrying.'),
        });
      }
    };
    try {
      if (mode === 'lookup') {
        await lookup();
        return;
      }
      setNotice('');
      setRun({ kind: 'sending' });
      try {
        const runId = await postRun(intent, signal);
        if (!signal.aborted) openAcceptedRun(runId);
      } catch (error) {
        if (signal.aborted) return;
        if (ambiguous(error)) {
          await lookup();
        } else if (error instanceof ApiError && error.code === 'FORECAST_STALE' && upload.kind === 'ready') {
          setRun({ kind: 'idle' });
          setNotice('The forecast changed. Review the refreshed estimates and confirm Run again.');
          void refreshForecast(upload.file);
        } else {
          const fileUnavailable = error instanceof ApiError && error.status === 410;
          if (fileUnavailable) {
            setUpload({ kind: 'empty' });
            setForecast({ kind: 'empty' });
          }
          setRun({ kind: 'failed', problem: apiProblem(error, 'The workflow could not run.') });
        }
      }
    } finally {
      if (runController.current === controller) runController.current = null;
    }
  }

  const readyFile = upload.kind === 'ready' && eligibleAfter(upload.file.expiresAt, clock) ? upload.file : null;
  const forecastResult = forecast.kind === 'ready' ? forecast.forecast : null;
  const currentForecast = forecastResult && readyFile
    && forecastResult.versionId === versionId && forecastResult.inputId === readyFile.id
    && eligibleAfter(forecastResult.expiresAt, clock) ? forecastResult : null;
  const alternative = currentForecast?.alternatives.find((item) => item.priority === priority);
  const locked = run.kind === 'sending' || run.kind === 'looking-up' || run.kind === 'uncertain';
  const canRun = workflow.kind === 'loaded' && Boolean(alternative?.allowed) && !locked;

  function confirmRun() {
    if (!canRun || !readyFile || !currentForecast) return;
    if (!eligibleAfter(readyFile.expiresAt, Date.now())) {
      setClock(Date.now());
      return;
    }
    if (!eligibleAfter(currentForecast.expiresAt, Date.now())) {
      setNotice('The forecast expired. Review the refreshed estimates and confirm Run again.');
      void refreshForecast(readyFile);
      return;
    }
    void launch({
      workflow_version_id: versionId,
      input_upload_id: readyFile.id,
      priority,
      forecast_id: currentForecast.id,
      request_key: crypto.randomUUID(),
    }, 'send');
  }

  const uploadBusy = upload.kind === 'uploading' || upload.kind === 'checking' || upload.kind === 'looking-up';
  const selected = upload.kind !== 'empty';
  const displayedName = upload.kind === 'ready' ? upload.file.name : selected ? upload.intent.file.name : '';
  const displayedSize = upload.kind === 'ready' ? upload.file.size : selected ? upload.intent.file.size : 0;
  const inputKind = workflow.kind === 'loaded' ? workflow.inputKind : 'CSV';
  const imageInput = inputKind === 'IMAGE';
  const inputStatus = upload.kind === 'ready' ? readyFile ? 'Ready' : 'Expired'
    : upload.kind === 'uploading' ? upload.percent === null ? 'Uploading…' : `Uploading · ${upload.percent}%`
    : upload.kind === 'checking' ? `Checking ${imageInput ? 'image' : 'CSV'}…`
    : upload.kind === 'looking-up' ? 'Checking upload receipt…' : 'Unavailable';

  return (
    <section className="page launch-page" aria-label="Prepare a new run">
      <header className="page-header launch-header">
        <div>
          <button type="button" className="launch-link launch-breadcrumb" onClick={() => navigate('/workflows')}>Workflows</button>
          <h1>Prepare a new run</h1>
          <p className="muted">Reuse a saved workflow with a new input file.</p>
        </div>
        {workflow.kind === 'loaded' && (
          <button type="button" className="launch-button" disabled={locked}
            onClick={() => navigate(`/workflows/${encodeURIComponent(workflowId)}/edit`)}>Edit workflow</button>
        )}
      </header>

      {workflow.kind === 'loading' && <p className="panel launch-panel" role="status">Opening saved workflow…</p>}
      {workflow.kind === 'failed' && (
        <div className="panel launch-panel">
          <ErrorMessage problem={workflow.problem} />
          <button type="button" className="launch-button" onClick={() => {
            setWorkflow({ kind: 'loading' });
            setLookupAttempt((current) => current + 1);
          }}>Retry</button>
        </div>
      )}
      {workflow.kind === 'loaded' && (
        <div className="launch-grid">
          <div className="launch-inputs">
            <section className="panel launch-panel" aria-label="Saved workflow">
              <h2>{workflow.name}</h2>
              <p className="muted">Saved version v{workflow.version.version} · {workflow.version.graph.nodes.length} sequential blocks</p>
              <ol className="launch-steps">
                {versionSteps(workflow.version).map(([id, title]) => <li key={id} title={title}>{title}</li>)}
              </ol>
            </section>
            <section className="panel launch-panel" aria-labelledby={inputId}>
              <h2 id={inputId}>Input file</h2>
              <p className="muted">{imageInput ? capabilities.imageFormats.join(' / ') : 'CSV'} · maximum {fileLimitLabel(capabilities.maxUploadBytes)}, inclusive</p>
              {imageInput && capabilities.maxImagePixels && <p className="muted">Static images only · up to {capabilities.maxImagePixels.toLocaleString('en-US')} decoded pixels. The server verifies the content.</p>}
              <input ref={inputRef} type="file" accept={fileAccept(inputKind, capabilities.imageFormats)} hidden onChange={(event) => {
                const file = event.currentTarget.files?.item(0);
                event.currentTarget.value = '';
                if (file) chooseFile(file);
              }} />
              <div className={`launch-file ${selected ? '' : 'launch-drop'}`}
                onDragOver={(event) => { event.preventDefault(); }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (locked || runController.current) return;
                  const file = event.dataTransfer.files.item(0);
                  if (file) chooseFile(file);
                }}>
                <div className="launch-file-copy">
                  <strong>{selected ? displayedName : imageInput ? 'Drop an image here, or choose a file' : 'Drop a CSV here, or choose a file'}</strong>
                  {selected && <span className="muted">{new Intl.NumberFormat().format(displayedSize)} bytes</span>}
                </div>
                {selected && <span className={`launch-status ${readyFile ? 'ready' : ''}`} role="status">{inputStatus}</span>}
                <button type="button" className="launch-button" disabled={locked}
                  onClick={() => inputRef.current?.click()}>{selected ? 'Replace' : imageInput ? 'Choose image' : 'Choose CSV'}</button>
              </div>
              {uploadBusy && (
                <div className="launch-inline">
                  {upload.kind === 'uploading' && (
                    <progress aria-label="Upload progress" max={100} value={upload.percent ?? undefined} />
                  )}
                  <button type="button" className="launch-link" onClick={() => {
                    uploadController.current?.abort();
                    setUpload({ kind: 'failed', intent: upload.intent, recovery: 'lookup',
                      problem: { message: 'Upload interrupted. Check whether the file was received before retrying.' } });
                  }}>Stop waiting</button>
                </div>
              )}
              {upload.kind === 'failed' && (
                <>
                  <ErrorMessage problem={upload.problem} />
                  {upload.recovery && <button type="button" className="launch-button"
                    onClick={() => void transfer(upload.intent, upload.recovery ?? 'lookup')}>
                    {upload.recovery === 'send' ? 'Retry upload' : 'Check upload'}
                  </button>}
                </>
              )}
              {upload.kind === 'ready' && upload.file.image && <p className="muted launch-expiry">{imageDescription(upload.file.image)}</p>}
              {upload.kind === 'ready' && (upload.file.expiresAt === null
                ? <p className="muted launch-expiry">No expiry date provided.</p>
                : <p className="muted launch-expiry">
                  {readyFile ? 'Available until' : 'Expired'} <time dateTime={new Date(upload.file.expiresAt).toISOString()}>
                    {new Date(upload.file.expiresAt).toLocaleString()}
                  </time>{!readyFile && '. Choose another file to run.'}
                </p>)}
            </section>
            {isMock && !imageInput && <AdvancedInputPreview />}
          </div>

          <section className="panel launch-panel launch-settings" aria-label="Run settings">
            <div>
              <h2>Run settings</h2>
              <p className="muted">The selected priority applies to the whole workflow.</p>
            </div>
            <div>
              <span className="muted launch-label">Workflow version</span>
              <div>v{workflow.version.version} · validated on save</div>
            </div>
            <div>
              <span className="muted launch-label" id={`${priorityId}-label`}>Priority</span>
              <div className="launch-actions">
                <button type="button" className="launch-button" disabled={locked}
                  id={`${priorityId}-button`} aria-labelledby={`${priorityId}-label ${priorityId}-button`}
                  aria-haspopup="menu" aria-controls={anchor ? `${priorityId}-menu` : undefined}
                  aria-expanded={Boolean(anchor)} onClick={(event) => setAnchor(event.currentTarget)}>
                  {priority === 'BALANCED' ? 'Balanced' : priorityLabels[priority]} <span aria-hidden="true">▾</span>
                </button>
                <button type="button" className="launch-button primary" disabled={!canRun} onClick={confirmRun}>
                  <span aria-hidden="true">▷</span> Run workflow
                </button>
              </div>
              <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}
                slotProps={{ list: { className: 'launch-priority-options', id: `${priorityId}-menu`, 'aria-labelledby': `${priorityId}-label` } }}>
                {priorities.map((option) => {
                  const forecastOption = currentForecast?.alternatives.find((item) => item.priority === option);
                  return (
                    <MenuItem key={option} selected={option === priority} role="menuitemradio" aria-checked={option === priority}
                      onClick={() => { setPriority(option); setAnchor(null); }}>
                      <div className="launch-menu-item">
                        <strong>{priorityLabels[option]}</strong>
                        {currentForecast && forecastOption && (
                          <span className="muted">
                            {forecastOption.allowed ? estimates(forecastOption, currentForecast.currency) : blockingMessage(forecastOption)}
                          </span>
                        )}
                      </div>
                    </MenuItem>
                  );
                })}
              </Menu>
              {!readyFile && <p className="muted launch-estimate">A complete, checked input file is required.</p>}
              {readyFile && forecast.kind === 'loading' && <p className="muted launch-estimate" role="status">Calculating estimates…</p>}
              {readyFile && forecast.kind === 'failed' && (
                <>
                  <ErrorMessage problem={forecast.problem} />
                <button type="button" className="launch-button" disabled={locked}
                    onClick={() => void refreshForecast(readyFile)}>Retry forecast</button>
                </>
              )}
              {readyFile && forecastResult && !currentForecast && (
                <div className="launch-estimate">
                  <span className="muted">Forecast expired. Refresh estimates before running.</span>
                  <button type="button" className="launch-button" disabled={locked}
                    onClick={() => void refreshForecast(readyFile)}>Refresh estimates</button>
                </div>
              )}
              {currentForecast && alternative && (
                <div className="launch-estimate" aria-live="polite">
                  <strong>{estimates(alternative, currentForecast.currency)}</strong>
                  <span className="muted">Approximate whole-workflow estimate</span>
                  {currentForecast.accountingScope && <span className="muted">{currentForecast.accountingScope}</span>}
                  {alternative.evidence === 'LIMITED' && (
                    <span className="launch-caution">Limited evidence · {alternative.uncertainty || 'Higher uncertainty'}</span>
                  )}
                  {alternative.evidence === 'UNAVAILABLE' && (
                    <span className="muted">{alternative.uncertainty || 'No numerical estimate available.'}</span>
                  )}
                  {!alternative.allowed && <span className="launch-caution">{blockingMessage(alternative)}</span>}
                </div>
              )}
            </div>
            {notice && <p className="launch-caution" role="status">{notice}</p>}
            {run.kind === 'sending' && <p role="status">Submitting the run…</p>}
            {run.kind === 'looking-up' && <p role="status">Checking whether the run started…</p>}
            {(run.kind === 'uncertain' || run.kind === 'failed') && <ErrorMessage problem={run.problem} />}
            {run.kind === 'uncertain' && (
              <button type="button" className="launch-button" onClick={() => void launch(run.intent, run.recovery)}>
                {run.recovery === 'send' ? 'Retry the same request' : 'Check run status'}
              </button>
            )}
            <p className="muted">The platform selects an eligible environment for each block.</p>
          </section>
        </div>
      )}
    </section>
  );
}
