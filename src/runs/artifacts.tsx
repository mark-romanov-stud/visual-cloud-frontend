import { Feedback, Panel } from '../shared/ui';
import { useEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import { imageDescription } from '../contracts/capabilities';
import { api, ApiError } from '../api';
import { type RunArtifact, type RunSnapshot, type RunUpload } from './model';
import { dateLabel, sizeLabel } from './presentation';

function useExpired(expiresAt: string | null) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!expiresAt) return;
    const expiration = Date.parse(expiresAt);
    if (expiration <= now) return;
    const remaining = expiration - Date.now();
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(2_147_483_647, Math.max(0, remaining)));
    return () => window.clearTimeout(timer);
  }, [expiresAt, now]);
  return expiresAt !== null && Date.parse(expiresAt) <= now;
}

export function FileDownload({ file }: { file: RunUpload }) {
  const expired = useExpired(file.expiresAt);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const unavailableReason = unavailable
    ?? (expired || file.unavailableReason === 'UPLOAD_EXPIRED' ? 'File expired.' : !file.canDownload ? 'File unavailable.' : null);

  async function download() {
    if (active.current || unavailableReason) return;
    const controller = new AbortController();
    active.current = controller;
    setFailure(null);
    setBusy(true);
    try {
      const bytes = await api.download(`/uploads/${encodeURIComponent(file.id)}/download`, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(bytes);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && (error.status === 404 || error.status === 410)) {
        setUnavailable(error.code === 'UPLOAD_EXPIRED' ? 'File expired.' : 'File unavailable.');
      } else {
        setFailure('Download interrupted. Try again.');
      }
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="run-file-row">
    <div className="run-file-label">
      <strong>{file.name}</strong>
      <div className="muted">{file.image ? imageDescription(file.image) : file.media} · {sizeLabel(file.bytes)}{file.expiresAt && ` · Expires ${dateLabel(file.expiresAt)}`}</div>
      {unavailableReason && <div className="run-file-note" role={unavailable ? 'status' : undefined}>{unavailableReason}</div>}
      {failure && <Feedback kind="alert" as="div" className="run-file-note">{failure}</Feedback>}
    </div>
    <Button type="button" variant="outlined" size="small" onClick={() => void download()}
      aria-label={`Download ${file.name}`} disabled={Boolean(unavailableReason) || busy}>
      {busy ? 'Downloading…' : 'Download'}
    </Button>
  </div>;
}

function ArtifactGroup({ title, files, empty }: {
  title: string; files: RunArtifact[]; empty?: string;
}) {
  return <Panel as="section" className="run-panel" aria-label={title}>
    <h2>{title}</h2>
    {files.length > 0
      ? files.map(({ file, attemptId }) => <FileDownload key={`${file.id}/${attemptId}`} file={file} />)
      : <p className="muted">{empty}</p>}
  </Panel>;
}

export function RunArtifacts({ snapshot }: { snapshot: RunSnapshot }) {
  const empty = snapshot.run.status === 'SUCCEEDED' ? 'No result files were published for this run.'
    : snapshot.run.status === 'FAILED' || snapshot.run.status === 'CANCELLED'
      ? 'This run did not publish a result file.' : 'Result files will appear when available.';

  return <>
    <ArtifactGroup title="Results" files={snapshot.results} empty={empty} />
    {snapshot.intermediateFiles.length > 0 &&
      <ArtifactGroup title="Intermediate files" files={snapshot.intermediateFiles} />}
  </>;
}
