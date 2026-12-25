import { Panel, Feedback } from '../../shared/ui';
import { useId, useRef } from 'react';
import { isMock } from '../../api';
import { fileAccept, imageDescription, type InputCapabilities, type InputKind } from '../../contracts/capabilities';
import type { UploadedFile, UploadIntent } from '../api';
import { AdvancedInputPreview } from '../advanced-input-preview';
import { fileLimitLabel, type Recovery, type UploadState } from '../model';
import { ErrorMessage } from './ErrorMessage';

interface InputPanelProps {
  capabilities: InputCapabilities;
  inputKind: InputKind;
  upload: UploadState;
  readyFile: UploadedFile | null;
  locked: boolean;
  isRunInFlight: () => boolean;
  chooseFile: (file: File) => void;
  stopWaiting: (intent: UploadIntent) => void;
  transfer: (intent: UploadIntent, mode: Recovery) => Promise<void>;
}

export function InputPanel({ capabilities, inputKind, upload, readyFile, locked, isRunInFlight, chooseFile, stopWaiting, transfer }: InputPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const uploadBusy = upload.kind === 'uploading' || upload.kind === 'checking' || upload.kind === 'looking-up';
  const selected = upload.kind !== 'empty';
  const displayedName = upload.kind === 'ready' ? upload.file.name : selected ? upload.intent.file.name : '';
  const displayedSize = upload.kind === 'ready' ? upload.file.size : selected ? upload.intent.file.size : 0;
  const imageInput = inputKind === 'IMAGE';
  const inputStatus = upload.kind === 'ready' ? readyFile ? 'Ready' : 'Expired'
    : upload.kind === 'uploading' ? upload.percent === null ? 'Uploading…' : `Uploading · ${upload.percent}%`
    : upload.kind === 'checking' ? `Checking ${imageInput ? 'image' : 'CSV'}…`
    : upload.kind === 'looking-up' ? 'Checking upload receipt…' : 'Unavailable';

  return (
    <>
      <Panel as="section" className="launch-panel" aria-labelledby={inputId}>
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
            if (locked || isRunInFlight()) return;
            const file = event.dataTransfer.files.item(0);
            if (file) chooseFile(file);
          }}>
          <div className="launch-file-copy">
            <strong>{selected ? displayedName : imageInput ? 'Drop an image here, or choose a file' : 'Drop a CSV here, or choose a file'}</strong>
            {selected && <span className="muted">{new Intl.NumberFormat().format(displayedSize)} bytes</span>}
          </div>
          {selected && <Feedback as="span" className={`launch-status ${readyFile ? 'ready' : ''}`} kind="status">{inputStatus}</Feedback>}
          <button type="button" className="launch-button" disabled={locked}
            onClick={() => inputRef.current?.click()}>{selected ? 'Replace' : imageInput ? 'Choose image' : 'Choose CSV'}</button>
        </div>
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
      </Panel>
      {isMock && !imageInput && <AdvancedInputPreview />}
    </>
  );
}
