import { useId, useRef, useState } from 'react';

const maxFileBytes = 10 * 1024 * 1024;
const maxImagePixels = 20_000_000;

type PreviewResult = { kind: 'checking' | 'valid' | 'invalid'; message: string };
type FileCheck = (file: File) => Promise<PreviewResult>;

async function checkJson(file: File): Promise<PreviewResult> {
  let contents: string;
  try {
    contents = await file.text();
  } catch {
    return { kind: 'invalid', message: 'Could not read the file.' };
  }
  try {
    JSON.parse(contents);
    return { kind: 'valid', message: 'Valid JSON syntax.' };
  } catch {
    return { kind: 'invalid', message: 'Invalid JSON syntax.' };
  }
}

async function checkImage(file: File): Promise<PreviewResult> {
  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = bitmap;
    bitmap.close();
    if (width * height > maxImagePixels) {
      return { kind: 'invalid', message: 'Image exceeds 20,000,000 decoded pixels.' };
    }
    return { kind: 'valid', message: `Image decoded locally · ${width} × ${height} pixels.` };
  } catch {
    return { kind: 'invalid', message: 'Invalid image or this browser could not decode it.' };
  }
}

function Feedback({ result }: { result: PreviewResult | null }) {
  if (!result) return null;
  if (result.kind === 'invalid') return <p className="launch-error" role="alert">{result.message}</p>;
  return <p role="status">{result.message}</p>;
}

function FilePreview({ format, accept, check }: { format: string; accept: string; check: FileCheck }) {
  const [result, setResult] = useState<PreviewResult | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const selection = useRef(0);

  async function inspect(file: File) {
    const currentSelection = ++selection.current;
    if (file.size > maxFileBytes) {
      setResult({ kind: 'invalid', message: 'File exceeds 10 MiB.' });
      return;
    }
    setResult({ kind: 'checking', message: 'Checking file locally…' });
    const checked = await check(file);
    if (selection.current === currentSelection) setResult(checked);
  }

  return (
    <div className="launch-preview-control" role="group" aria-label={`${format} preview`}>
      <input ref={picker} type="file" accept={accept} hidden aria-label={`${format} file`}
        onChange={(event) => {
          const file = event.currentTarget.files?.item(0);
          event.currentTarget.value = '';
          if (file) void inspect(file);
        }} />
      <button type="button" className="launch-button" onClick={() => picker.current?.click()}>
        Choose {format === 'JSON' ? 'JSON' : 'image'}
      </button>
      <Feedback result={result} />
    </div>
  );
}

export function AdvancedInputPreview() {
  const urlId = useId();
  const [urlResult, setUrlResult] = useState<PreviewResult | null>(null);

  return (
    <details className="panel launch-panel launch-preview">
      <summary>Additional input preview</summary>
      <div className="launch-preview-body">
        <p className="muted">
          Demo · Local checks only. JSON syntax and image decoding use files up to 10 MiB.
          Images may contain up to 20,000,000 decoded pixels. The run uses the CSV selected above.
        </p>
        <FilePreview format="JSON" accept=".json,application/json" check={checkJson} />
        <FilePreview format="Image" accept="image/*" check={checkImage} />
        <form className="launch-preview-control" onSubmit={(event) => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get('url');
          const candidate = typeof value === 'string' ? value.trim() : '';
          const parsed = URL.canParse(candidate) ? new URL(candidate) : null;
          const valid = /^https:\/\/[^/\\\s]/i.test(candidate) && parsed?.protocol === 'https:';
          setUrlResult(valid
            ? { kind: 'valid', message: 'Valid HTTPS URL syntax.' }
            : { kind: 'invalid', message: 'Enter a valid HTTPS URL.' });
        }}>
          <label htmlFor={urlId}>HTTPS URL</label>
          <div className="launch-preview-url">
            <input id={urlId} name="url" type="text" inputMode="url" autoComplete="off"
              onChange={() => setUrlResult(null)} aria-invalid={urlResult?.kind === 'invalid' || undefined} />
            <button type="submit" className="launch-button">Check HTTPS URL</button>
          </div>
          <Feedback result={urlResult} />
        </form>
      </div>
    </details>
  );
}
