import { createRoot } from 'react-dom/client';

const container = document.getElementById('component-root');
if (!container) throw new Error('Missing component root.');

const root = createRoot(container);
const component = new URLSearchParams(location.search).get('component');

switch (component) {
  case 'run-status': {
    const { RunStatus } = await import('../../src/runs/presentation');
    root.render(<RunStatus value="SUCCEEDED" />);
    break;
  }
  case 'file-download': {
    const { FileDownload } = await import('../../src/runs/artifacts');
    root.render(<FileDownload file={{
      id: 'expired-upload',
      name: 'result.csv',
      media: 'CSV',
      bytes: 42,
      previewMetadata: {
        state: 'EXPIRED', availability: { can_download: false },
        expires_at: '2020-01-01T00:00:00Z', size_bytes: 42, media_kind: 'CSV',
        image_format: null, width: null, height: null, decoded_pixels: null,
      },
      expiresAt: '2020-01-01T00:00:00Z',
      canDownload: false,
      unavailableReason: 'File expired.',
    }} />);
    break;
  }
  case 'advanced-input-preview': {
    const { AdvancedInputPreview } = await import('../../src/launch/advanced-input-preview');
    root.render(<AdvancedInputPreview />);
    break;
  }
  case 'shared-ui': {
    const { PageHeader, Panel, LabelledInput, Feedback } = await import('../../src/shared/ui');
    const { ThemeRoot } = await import('../../src/app/ThemeRoot');
    await import('../../src/style.css');
    root.render(<ThemeRoot>
      <PageHeader className="example-heading"><h1>Shared UI</h1></PageHeader>
      <Panel as="section" className="example-panel" aria-label="Example settings">
        <LabelledInput id="example-email" label="Email" className="example-input" type="email" required />
        <Feedback kind="status">Saving</Feedback>
        <Feedback kind="alert" as="div">Could not save</Feedback>
      </Panel>
    </ThemeRoot>);
    break;
  }
  case 'shared-chain-file': {
    const { StepChain, FileCard } = await import('../../src/shared/ui');
    const { ThemeRoot } = await import('../../src/app/ThemeRoot');
    const { FileSpreadsheet } = await import('lucide-react');
    await import('../../src/style.css');
    const steps = ['validate','filter','filter','transform','resize','validate','filter','export']
      .map((code,index) => ({ id: String(index), code, label: code }));
    root.render(<ThemeRoot>
      <StepChain steps={steps} variant="icons" />
      <StepChain steps={steps} />
      <FileCard label="sample.csv" icon={<FileSpreadsheet />} metadata="CSV · 42 bytes" status={<span role="status">Available</span>} actions={<button>Download sample</button>} />
      <FileCard label="legacy.csv" metadata={0} />
    </ThemeRoot>);
    break;
  }
  case 'adaptive-panel': {
    const { useState } = await import('react');
    const { ThemeRoot } = await import('../../src/app/ThemeRoot');
    const { AdaptivePanel } = await import('../../src/shared/ui');
    await import('../../src/style.css');
    function Example() {
      const [anchor, setAnchor] = useState<HTMLElement | null>(null);
      return <div style={{ padding: 24 }}>
        <button onClick={event => setAnchor(event.currentTarget)}>Settings</button>
        {anchor && <AdaptivePanel open anchor={anchor} onClose={() => setAnchor(null)} labelledBy="settings-example">
          <section style={{ padding: 20 }}>
            <h2 id="settings-example">Operation settings</h2>
            <label htmlFor="example-parameter">Parameter</label>
            <input id="example-parameter" defaultValue="test" />
            <button onClick={() => setAnchor(null)}>Close</button>
          </section>
        </AdaptivePanel>}
      </div>;
    }
    root.render(<ThemeRoot><Example /></ThemeRoot>);
    break;
  }
  case 'mui-focus': {
    const { Button } = await import('@mui/material');
    const { ThemeRoot } = await import('../../src/app/ThemeRoot');
    await import('../../src/style.css');
    root.render(<ThemeRoot><Button variant="outlined">Open workflow</Button></ThemeRoot>);
    break;
  }
  default:
    throw new Error('Select a component to mount.');
}
