# Visual Cloud Platform

Visual Cloud Platform is a browser-based workspace for creating and running reusable file-processing workflows. Instead of writing a separate script for every input, users assemble a graph of operations, save a version of that graph, select a file and an execution priority, and monitor the resulting run.

This repository contains the React frontend, a development mock, API contracts and automated tests. The connected application supports sequential CSV and capability-gated IMAGE workflows, plus published research aggregates, server-enabled registration, email verification and reset. The connected UI gates management, profile editing and cancellation on the current API capabilities; preview and recommendation use validated server data. The separate demonstration retains its own mock contract and history.

## Features

| Area | Capability |
| --- | --- |
| Workspace | Create, edit, save, reopen, pin and manage versioned workflows when advertised by the API. |
| Workflow editor | Compose CSV validation, filtering, transformation and export, or IMAGE Resize and PNG/JPEG export when advertised by the API. |
| Execution | Select a file, check input compatibility, compare forecast priorities and server advice, and start a run. |
| Monitoring | Track run and block status, inspect metrics and errors, preview/download available files and request cancellation when supported. |
| Reuse | Process another input through the same saved workflow version. |
| Research | Review published CSV/IMAGE historical aggregates and the separate full-cost B1 result; live trial-level data is not available. |

Desktop and tablet support graph authoring; the phone layout presents the same sequential workflow draft as an ordered editable chain. Launch, run monitoring, navigation and account flows adapt to the viewport. See the [usage guide](docs/USAGE.md) and [design documentation](docs/DESIGN.md).

## Quick start

Requirements: Node.js 24+ and npm.

For a connected environment, copy the example environment file and configure the public API origins according to [local API setup](docs/LOCAL-STACK.md):

```sh
npm ci
cp .env.example .env.local
npm run dev -- --port 5173 --strictPort
```

For frontend development independently of backend services, start the connected-contract local HTTP mock. It renders the same capability-gated screens as the connected frontend:

```sh
npm run dev:mock -- --port 5174 --strictPort
```

Open the URL printed by Vite. The local mock accepts the synthetic test account described in [local API setup](docs/LOCAL-STACK.md); no actual credentials or cloud services are required. Registration, account management and workflow actions use local simulated data only. Published Research uses the same verified aggregate export as the connected application. For workflow-scoped history, open a saved workflow’s actions menu and choose **Run history**; see [connected workflow history and capability gates](docs/WORKFLOW-HISTORY.md). For legacy synthetic Research and older regression scenarios, use `npm run dev:mock:legacy`.

The separately published **demo** branch provides the self-contained Interactive Demo, including the static browser sandbox and Netlify deployment configuration. It builds on the same frontend and contracts.

## AWS staging

For the connected HTTPS test environment, run `npm run dev:staging` and follow the [staging integration and browser acceptance guide](docs/STAGING.md).

## Development and API integration

| Command | Purpose |
| --- | --- |
| `npm run dev:mock -- --port 5174 --strictPort` | Connected UI backed by the local HTTP mock |
| `npm run dev:mock:legacy -- --port 5174 --strictPort` | Legacy synthetic routes for historical test compatibility |
| `npm run dev -- --port 5173 --strictPort` | Frontend connected to the HTTP API |
| `npm run lint` | ESLint: TypeScript, React Hooks and layer boundaries |
| `npm run check` | TypeScript verification |
| `npm run build` | Production HTTP application with configured service origins |
| `npm run build:connected` | Production SPA for a shared HTTPS API origin |
| `npm run dev:staging` | Connect locally to AWS staging |

For a connected environment, copy [`.env.example`](.env.example) to `.env.local` and follow the [local API setup](docs/LOCAL-STACK.md). Never store credentials in Vite environment variables; client-side variables are embedded in the bundle.

## Tests

```sh
npm run lint
npm run check
npm run build
npx playwright install chromium
```

For component and full frontend regression commands, see [testing and acceptance](docs/ACCEPTANCE.md). The repository includes isolated component tests, domain and contract checks, browser workflows, a connected production artifact smoke and a CI secret scan. Production demo smoke tests are available on the separate demo branch.

CI checks TypeScript once, builds both production variants, runs contracts and artifact smoke once, and runs the complete root-level browser/component test inventory in three parallel, isolated, balanced shards. Each ordinary test file executes exactly once; the 126-state loading/error matrix is assigned by device (42 cases per shard, both themes). The existing `verify` check succeeds only if the build and every browser shard succeed. Local HTTP mock parity runs once on the third shard. Use `node tests/run-regression-shard.mjs --list 3` to inspect assignment; `npm test` remains the full serial local regression.

## Documentation

- [Usage and user journeys](docs/USAGE.md)
- [Architecture and technology choices](docs/ARCHITECTURE.md)
- [API integration and data contracts](docs/API.md)
- [Design system and adaptive layouts](docs/DESIGN.md)
- [Testing and acceptance criteria](docs/ACCEPTANCE.md)
- [Local API environment](docs/LOCAL-STACK.md)
- [AWS staging integration and acceptance](docs/STAGING.md)
- [FE2 v2 acceptance](docs/FE2-V2-ACCEPTANCE.md)
- [BE-09 browser acceptance and measurement report](docs/BE09-ACCEPTANCE.md)
- [Test data and research provenance](fixtures/README.md)

The [acceptance specification](docs/ACCEPTANCE.md#requirements-traceability) maps frontend and adaptive UI requirements to implementation and verification evidence.

### Visual regression

Use `npm run visual:capture` to collect review candidates and `npm run visual:check` to compare with explicitly approved screenshot goldens. The suite uses local deterministic HTTP fixtures and real pixel assertions, not a live backend. See [visual test instructions](tests/visual/README.md) for viewport/theme/state selection, approval, HTML diff reports, and independent Figma-reference comparison.
