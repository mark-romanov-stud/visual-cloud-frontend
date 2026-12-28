import { Feedback, FileCard, PendingIndicator } from '../../shared/ui';
import { useId, useRef } from 'react';
import { FileImage, FileSpreadsheet, FileText, RefreshCw, X } from 'lucide-react';
import { fileAccept, imageDescription, type InputCapabilities, type InputKind } from '../../contracts/capabilities';
import type { UploadedFile, UploadIntent } from '../api';
import sampleCsv from '../../../fixtures/input-valid.csv?raw';
import { fileLimitLabel, type Recovery, type UploadState } from '../model';
import { ErrorMessage } from './ErrorMessage';
import { fileDeadlineLabel } from '../../retention/deadline-label';
import { useRetryDeadline } from '../../shared/recovery/retry-after';

interface InputPanelProps {
  capabilities: InputCapabilities;
  inputKind: InputKind;
  upload: UploadState;
  readyFile: UploadedFile | null;
  fileExpired: boolean;
  locked: boolean;
  isRunInFlight: () => boolean;
  chooseFile: (file: File) => void;
  removeFile: () => void;
  stopWaiting: (intent: UploadIntent) => void;
  transfer: (intent: UploadIntent, mode: Recovery) => Promise<void>;
}

export function InputPanel({ capabilities, inputKind, upload, readyFile, fileExpired, locked, isRunInFlight, chooseFile, removeFile, stopWaiting, transfer }: InputPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dropRef = useRef<HTMLButtonElement>(null);
  const inputId = useId();
  const retryBlocked = useRetryDeadline(upload.kind === 'failed' ? upload.problem.retryAt : undefined);
  const uploadBusy = upload.kind === 'uploading' || upload.kind === 'checking' || upload.kind === 'looking-up';
  const selected = upload.kind !== 'empty';
  const displayedName = upload.kind === 'ready' ? upload.file.name : selected ? upload.intent.file.name : '';
  const displayedSize = upload.kind === 'ready' ? upload.file.size : selected ? upload.intent.file.size : 0;
  const imageInput = inputKind === 'IMAGE';
  const jsonEnabled = !imageInput && capabilities.jsonToCsv;
  const sourceJson = jsonEnabled && selected && upload.kind !== 'ready' && /\.json$/i.test(upload.intent.file.name);
  const FileIcon = imageInput ? FileImage : FileSpreadsheet;
  const format = imageInput ? capabilities.imageFormats.join(' / ') : sourceJson ? 'JSON' : 'CSV';
  const inputStatus = upload.kind === 'ready' ? readyFile ? 'Ready' : fileExpired ? 'Expired' : 'Unavailable'
    : upload.kind === 'uploading' ? upload.percent === null ? 'Uploading…' : `Uploading · ${upload.percent}%`
    : upload.kind === 'checking' ? sourceJson ? 'Converting JSON to CSV…' : `Checking ${imageInput ? 'image' : 'CSV'}…`
    : upload.kind === 'looking-up' ? 'Checking upload receipt…' : 'Unavailable';

  function openPicker() {
    if (!locked && !retryBlocked && !isRunInFlight()) inputRef.current?.click();
  }

  function removeSelection() {
    if (locked || isRunInFlight()) return;
    removeFile();
    requestAnimationFrame(() => dropRef.current?.focus());
  }

  return (
    <>
      <section className="launch-input" aria-labelledby={inputId}>
        <h3 className="launch-sr-only" id={inputId}>Input file</h3>
        <input ref={inputRef} type="file" accept={fileAccept(inputKind, capabilities.imageFormats, capabilities.jsonToCsv)} hidden onChange={(event) => {
          const file = event.currentTarget.files?.item(0);
          event.currentTarget.value = '';
          if (file) chooseFile(file);
        }} />
        <div className="launch-file-slot" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
          event.preventDefault();
          if (locked || retryBlocked || isRunInFlight()) return;
          const file = event.dataTransfer.files.item(0);
          if (file) chooseFile(file);
        }}>
          {!selected ? (
            <button type="button" ref={dropRef} className="launch-button launch-drop" disabled={locked}
              aria-label={imageInput ? 'Choose image' : jsonEnabled ? 'Choose CSV or JSON' : 'Choose CSV'} onClick={openPicker}>
              <span className="launch-drop-art" aria-hidden="true"><FileText size={42} strokeWidth={1.35} /><small>{jsonEnabled ? 'CSV/JSON' : inputKind}</small></span>
              <span className="launch-drop-desktop">Drop {imageInput ? 'an image' : jsonEnabled ? 'a CSV or JSON file' : 'a CSV'} here or <u>choose a file</u></span>
              <span className="launch-drop-phone">Choose {imageInput ? 'an image' : jsonEnabled ? 'a CSV or JSON file' : 'a CSV file'}</span>
              <span className="muted">Up to {fileLimitLabel(capabilities.maxUploadBytes)}, inclusive</span>
              {jsonEnabled && <span className="muted">JSON is converted to CSV before processing. Both source and converted file must fit the limit.</span>}
              {imageInput && capabilities.maxImagePixels && <span className="muted">Static images · up to {capabilities.maxImagePixels.toLocaleString('en-US')} decoded pixels</span>}
            </button>
          ) : (
            <FileCard className="launch-file" copyClassName="launch-file-copy"
              label={displayedName}
              icon={<FileIcon size={23} />}
              metadata={<span className="launch-file-meta">{format} · {new Intl.NumberFormat().format(displayedSize)} bytes{readyFile && <Feedback as="span" className="launch-status ready" kind="status">{inputStatus}</Feedback>}</span>}
              status={!readyFile && <span className="launch-status">{uploadBusy && <PendingIndicator />}{inputStatus}</span>}
              actions={<div className="launch-file-actions">
                <button type="button" className="launch-icon-button" disabled={locked || retryBlocked} aria-label="Replace file" title="Replace file" onClick={openPicker}>
                  <RefreshCw size={17} aria-hidden="true" />
                </button>
                <button type="button" className="launch-icon-button" disabled={locked} aria-label="Remove file" title="Remove file" onClick={removeSelection}>
                  <X size={19} aria-hidden="true" />
                </button>
              </div>} />
          )}
        </div>
        {selected && !readyFile && <Feedback className="launch-sr-only" kind="status">
          {upload.kind === 'uploading' ? 'Uploading…' : inputStatus}
        </Feedback>}
        {!imageInput && !selected && <button type="button" className="launch-link launch-sample" disabled={locked}
          onClick={() => { if (!locked && !isRunInFlight()) chooseFile(new File([sampleCsv], 'sample.csv', {type:'text/csv'})); }}>Use sample CSV</button>}
        {uploadBusy && (
          <div className="launch-inline">
            {upload.kind === 'uploading' && (
              <progress aria-label="Upload progress" max={100} value={upload.percent ?? undefined} />
            )}
            <button type="button" className="launch-link" onClick={() => stopWaiting(upload.intent)}>Stop waiting</button>
          </div>
        )}
        {upload.kind === 'failed' && (
          <>
            <ErrorMessage problem={upload.problem} />
            {upload.recovery && <button type="button" className="launch-button" disabled={retryBlocked}
              onClick={() => void transfer(upload.intent, upload.recovery ?? 'lookup')}>
              {upload.recovery === 'send' ? 'Retry upload' : 'Check upload'}
            </button>}
          </>
        )}
        {upload.kind === 'ready' && upload.convertedFromJson && <Feedback as="p" className="muted launch-expiry" kind="status">
          The server converted your JSON to CSV. The file size shown is for the CSV. Results are exported as CSV.
        </Feedback>}
        {upload.kind === 'ready' && upload.file.image && <p className="muted launch-expiry">{imageDescription(upload.file.image)}</p>}
        {upload.kind === 'ready' && (upload.file.expiresAt !== null || !readyFile) && <p className="muted launch-expiry">
            {readyFile ? 'Available until' : fileExpired ? 'Input expired' : 'Input unavailable'}
            {upload.file.expiresAt !== null && <> <time dateTime={new Date(upload.file.expiresAt).toISOString()}>
              {fileDeadlineLabel(upload.file.expiresAt)}
            </time></>}
            {!readyFile && '. Choose another file to run.'}
          </p>}
      </section>
    </>
  );
}
