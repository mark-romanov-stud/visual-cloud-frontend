import { Feedback, FileCard } from '../shared/ui';
import Button from '@mui/material/Button';
import { Download, Eye } from 'lucide-react';
import { imageDescription } from '../contracts/capabilities';
import { type RunArtifact, type RunSnapshot, type RunUpload } from './model';
import { dateLabel, sizeLabel } from './presentation';
import { FilePreviewDialog } from './FilePreviewDialog';
import { useFileActions } from './use-file-actions';

export function FileDownload({ file, onUnavailable }: { file: RunUpload; onUnavailable?: () => void }) {
  const { unavailableReason, failure, busy, canPreview, preview, download, openPreview, closePreview } = useFileActions(file, onUnavailable);
  return <>
    <FileCard className="run-file-row" copyClassName="run-file-label" label={file.name}
      metadata={`${file.image ? imageDescription(file.image) : file.media} · ${sizeLabel(file.bytes)}${file.expiresAt ? ` · Expires ${dateLabel(file.expiresAt)}` : ''}`}
      note={<>
        {unavailableReason && <div className="run-file-note" role="status">{unavailableReason}</div>}
        {failure && <Feedback kind="alert" as="div" className="run-file-note">{failure}</Feedback>}
      </>}
      actions={!unavailableReason && <div className="run-file-actions">
        {canPreview && <Button type="button" variant="outlined" size="small" onClick={() => { if (!preview) void openPreview(); }}
          aria-label={`Preview ${file.name}`} disabled={busy} aria-disabled={Boolean(preview)}>
          <Eye size={16} aria-hidden="true" /> Preview
        </Button>}
        <Button type="button" variant="outlined" size="small" onClick={() => void download()}
          aria-label={`Download ${file.name}`} disabled={busy || Boolean(preview)}>
          <Download size={16} aria-hidden="true" /> {busy ? 'Downloading…' : 'Download'}
        </Button>
      </div>} />
    {preview && <FilePreviewDialog name={file.name} preview={preview} close={closePreview} />}
  </>;
}

function ArtifactGroup({ title, files, empty, onUnavailable }: {
  title: string; files: RunArtifact[]; empty?: string; onUnavailable?: () => void;
}) {
  return <section className="run-results" aria-label={title}>
    <h2>{title}</h2>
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
