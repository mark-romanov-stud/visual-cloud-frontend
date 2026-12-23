# Visual Cloud Platform

Visual Cloud Platform is a browser-based workspace for creating and running reusable file-processing workflows. Instead of writing a separate script for every input, users assemble a graph of operations, save a version of that graph, select a file and an execution priority, and monitor the resulting run.

This branch extends the main React frontend with a self-contained Interactive Demo, API contracts and automated tests. The connected application supports sequential CSV workflows; the demonstration also illustrates workflow management, registration, history and research views.

## Features

| Area | Capability |
| --- | --- |
| Workspace | Create, edit, save and reopen versioned workflows. |
| Workflow editor | Compose operations (validation, filtering, transformation, export) and configure their parameters. |
| Execution | Select a file, check input compatibility, compare forecast priorities and start a run. |
| Monitoring | Track run and block status, inspect metrics and errors, and download available results. |
| Reuse | Process another input through the same saved workflow version. |
| Research | Review the published CSV experiment aggregates; illustrative individual runs are labeled as synthetic. |

Desktop and tablet support workflow authoring. The phone layout focuses on opening and executing saved workflows, monitoring results and navigation. See the [usage guide](docs/USAGE.md) and [design documentation](docs/DESIGN.md).

## Quick start

Requirements: Node.js 24+ and npm.

```sh
npm ci
npm run dev:static-demo
```

Open the URL printed by Vite and select **Enter demo**. No account, backend or external credentials are required. The demonstration uses synthetic visitor data and processes CSV within the browser. Do not upload confidential files.

To run the production demonstration locally:

```sh
npm run build:static-demo
npm run preview:static-demo
```

The build produces `dist-static-demo/`, suitable for static hosting. The [deployment guide](docs/DEMO.md) covers Netlify and the optional Node.js demo.

## Development and API integration

| Command | Purpose |
| --- | --- |
| `npm run dev:static-demo` | Browser-only demo during development |
| `npm run dev:mock -- --port 5174 --strictPort` | Development server with local HTTP mock |
| `npm run dev -- --port 5173 --strictPort` | Frontend connected to the HTTP API |
| `npm run check` | TypeScript verification |
| `npm run build` | Production HTTP application |
| `npm run build:static-demo` | Static browser demonstration |
| `npm run build:demo` | Production bundle for the optional Node.js demo |

For a connected environment, copy [`.env.example`](.env.example) to `.env.local` and follow the [local API setup](docs/LOCAL-STACK.md). Never store credentials in Vite environment variables; client-side variables are embedded in the bundle.

## Tests

```sh
npm run check
npm run build:static-demo
npx playwright install chromium
npm run test:static-demo
```

The static test runs without backend services. For component and full frontend regression tests, see [testing and acceptance](docs/ACCEPTANCE.md). The repository includes isolated component tests, domain and contract checks, browser workflows, and production demo smoke tests.

## Documentation

- [Usage and user journeys](docs/USAGE.md)
- [Architecture and technology choices](docs/ARCHITECTURE.md)
- [API integration and data contracts](docs/API.md)
- [Design system and adaptive layouts](docs/DESIGN.md)
- [Testing and acceptance criteria](docs/ACCEPTANCE.md)
- [Demo deployment](docs/DEMO.md)
- [Local API environment](docs/LOCAL-STACK.md)
- [Test data and research provenance](fixtures/README.md)

The [acceptance specification](docs/ACCEPTANCE.md#requirements-traceability) maps frontend and adaptive UI requirements to implementation and verification evidence.
