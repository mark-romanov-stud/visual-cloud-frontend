import { useCallback, useId, useRef } from 'react';
import { Feedback, FileCard, PendingIndicator } from '../shared/ui';
import Button from '@mui/material/Button';
import { Download, Eye, File, Table2, Image as ImageIcon } from 'lucide-react';
import { imageDescription } from '../contracts/capabilities';
import { type RunArtifact, type RunSnapshot, type RunUpload } from './model';
import { sizeLabel } from './presentation';
import { FilePreviewDialog, InlineFilePreview } from './FilePreviewDialog';
import { fileDeadlineLabel } from '../retention/deadline-label';
import { useFileActions } from './use-file-actions';

export function FileDownload({ file, onUnavailable }: { file: RunUpload; onUnavailable?: () => void }) {
  const { unavailableReason, failure, busy, retryBlocked, canPreview, preview, download, openPreview, closePreview } = useFileActions(file, onUnavailable);
  const previewId = useId();
  const previewTrigger = useRef<HTMLButtonElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const restoreFocus = useCallback(() => {
    const trigger = previewTrigger.current;
    if (trigger?.isConnected && !trigger.disabled) trigger.focus({preventScroll:true});
    else if (shell.current?.isConnected) shell.current.focus({preventScroll:true});
    else document.querySelector<HTMLElement>('.run-page h1[tabindex="-1"]')?.focus({preventScroll:true});
  }, []);
  const csv = file.previewMetadata.media_kind === 'CSV';
  const Icon = csv ? Table2 : file.image ? ImageIcon : File;
  function closeInline() {
    closePreview();
    requestAnimationFrame(() => { if (document.activeElement === document.body) restoreFocus(); });
  }
  return <div ref={shell} className="run-file-shell" tabIndex={-1} role="group" aria-label={`File ${file.name}`}>
    <FileCard className="run-file-row" copyClassName="run-file-label" label={file.name} icon={<Icon size={24} />}
      metadata={<>{file.image ? imageDescription(file.image) : csv ? "CSV" : file.media} · {sizeLabel(file.bytes)}
        {file.expiresAt && <> · Expires <time dateTime={file.expiresAt}>{fileDeadlineLabel(file.expiresAt)}</time></>}</>}
      note={<>
        {unavailableReason && <div className="run-file-note" role="status">{unavailableReason}</div>}
        {failure && <Feedback kind="alert" as="div" className="run-file-note">{failure}</Feedback>}
      </>}
      actions={!unavailableReason && <div className="run-file-actions">
        {canPreview && <Button ref={previewTrigger} className="run-file-preview" type="button" size="small"
          onClick={() => { if (preview && csv) closeInline(); else if (!preview) void openPreview(); }}
          aria-label={`Preview ${file.name}`} title="Preview file" disabled={busy || retryBlocked}
          aria-expanded={csv ? Boolean(preview) : undefined} aria-controls={csv && preview ? previewId : undefined}
          aria-disabled={!csv && Boolean(preview)}>
          {preview?.kind === 'loading' ? <PendingIndicator /> : <Eye size={21} aria-hidden="true" />}
        </Button>}
        <Button className="run-file-download" type="button" variant="contained" size="small" onClick={() => void download()}
          aria-label={`Download ${file.name}`} aria-busy={busy || undefined} title={busy ? 'Downloading…' : 'Download file'} disabled={busy || retryBlocked || Boolean(preview)}>
          {busy ? <PendingIndicator /> : <Download size={21} aria-hidden="true" />}
        </Button>
        {busy && <span className="run-a11y-label" role="status">Downloading…</span>}
      </div>} />
    {preview && (csv
      ? <InlineFilePreview id={previewId} name={file.name} preview={preview} close={closeInline} restoreFocus={restoreFocus} />
      : <FilePreviewDialog name={file.name} preview={preview} close={closePreview} />)}
  </div>;
}

function ArtifactGroup({ title, files, empty, onUnavailable }: {
  title: string; files: RunArtifact[]; empty?: string; onUnavailable?: () => void;
}) {
  return <section className="run-results" aria-label={title}>
    <h2 className={title === "Results" && files.length > 0 ? "run-a11y-label" : undefined}>{title}</h2>
    {files.length > 0
      ? files.map(({ file, attemptId }) => <FileDownload key={`${file.id}/${attemptId}`} file={file} onUnavailable={onUnavailable} />)
      : <p className="muted">{empty}</p>}
  </section>;
}

export function RunArtifacts({ snapshot, onUnavailable }: { snapshot: RunSnapshot; onUnavailable?: () => void }) {
  const empty = snapshot.run.status === 'SUCCEEDED' ? 'No result files were published for this run.'
    : snapshot.run.status === 'FAILED' || snapshot.run.status === 'CANCELLED'
      ? 'This run did not publish a result file.' : 'Result files will appear when available.';

  return <>
    <ArtifactGroup title="Results" files={snapshot.results} empty={empty} onUnavailable={onUnavailable} />
    {snapshot.run.status === 'CANCELLED' && snapshot.intermediateFiles.length > 0 &&
      <ArtifactGroup title="Intermediate files" files={snapshot.intermediateFiles} onUnavailable={onUnavailable} />}
  </>;
}
