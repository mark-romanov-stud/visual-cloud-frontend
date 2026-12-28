import { fileAccept, type InputCapabilities, type InputKind } from '../contracts/capabilities';

interface ChosenFile {
  workflowId: string;
  versionId: string;
  file: File;
}

let chosen: ChosenFile | null = null;

export function pickFileAndOpenLaunch(workflowId: string, versionId: string, navigate: (path: string) => void, capabilities: InputCapabilities, inputKind?: InputKind | null) {
  const input = document.createElement('input');
  input.type = 'file';
  const kinds = inputKind && capabilities.jsonToCsv ? [inputKind] : capabilities.kinds;
  input.accept = kinds.map(kind => fileAccept(kind, capabilities.imageFormats, capabilities.jsonToCsv)).filter(Boolean).join(',');
  input.hidden = true;
  input.addEventListener('cancel', () => input.remove(), { once: true });
  input.addEventListener('change', () => {
    const file = input.files?.item(0);
    input.remove();
    if (!file) return;
    const selected = { workflowId, versionId, file };
    chosen = selected;
    window.setTimeout(() => {
      if (chosen === selected) chosen = null;
    }, 30_000);
    navigate(`/workflows/${encodeURIComponent(workflowId)}/versions/${encodeURIComponent(versionId)}/launch`);
  }, { once: true });
  document.body.append(input);
  input.click();
}

export function takeLaunchFile(workflowId: string, versionId: string): File | null {
  if (chosen?.workflowId !== workflowId || chosen.versionId !== versionId) return null;
  const file = chosen.file;
  chosen = null;
  return file;
}
