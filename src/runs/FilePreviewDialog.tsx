import { useId } from 'react';
import Button from '@mui/material/Button';
import { Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { Feedback } from '../shared/ui';
import type { PreviewView } from './use-file-actions';
import './preview.css';

export function FilePreviewDialog({ name, preview, close }: { name: string; preview: PreviewView; close: () => void }) {
  const titleId = useId();
  return <Dialog open onClose={close} maxWidth="md" fullWidth aria-labelledby={titleId}
    onKeyDown={event => event.stopPropagation()}>
    <DialogTitle id={titleId} className="file-preview-title">Preview {name}</DialogTitle>
    <DialogContent dividers>
      {preview.kind === 'loading' && <Feedback kind="status">Loading preview…</Feedback>}
      {preview.kind === 'csv' && <>
        <p className="muted">{preview.value.truncated ? 'Showing the first 50 records. Download the file for all records.'
          : preview.value.rows.length === 0 ? 'This file contains a header and no data records.'
          : `${preview.value.rows.length} data record${preview.value.rows.length === 1 ? '' : 's'}.`}</p>
        <div className="file-preview-scroll" role="region" aria-label="CSV preview table" tabIndex={0}>
          <table className="file-preview-table">
            <thead><tr>{preview.value.header.map((cell, index) => <th scope="col" key={index}>{cell}</th>)}</tr></thead>
            <tbody>{preview.value.rows.map((row, index) => <tr key={index}>
              {row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </>}
      {preview.kind === 'image' && <figure className="file-preview-image">
        <img src={preview.url} alt={`Preview of ${name}`} />
        <figcaption className="muted">{preview.width} × {preview.height} px</figcaption>
      </figure>}
    </DialogContent>
    <DialogActions><Button onClick={close} autoFocus>Close</Button></DialogActions>
  </Dialog>;
}
