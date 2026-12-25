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
      expiresAt: '2020-01-01T00:00:00Z',
      canDownload: true,
      unavailableReason: null,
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
    root.render(<>
      <PageHeader className="example-heading"><h1>Shared UI</h1></PageHeader>
      <Panel as="section" className="example-panel" aria-label="Example settings">
        <LabelledInput id="example-email" label="Email" type="email" required />
        <Feedback kind="status">Saving</Feedback>
        <Feedback kind="alert" as="div">Could not save</Feedback>
      </Panel>
    </>);
    break;
  }
  case 'mui-focus': {
    const { Button, CssBaseline, ThemeProvider } = await import('@mui/material');
    const { theme } = await import('../../src/app/theme');
    await import('../../src/style.css');
    root.render(<ThemeProvider theme={theme}><CssBaseline /><Button variant="outlined">Open workflow</Button></ThemeProvider>);
    break;
  }
  default:
    throw new Error('Select a component to mount.');
}
