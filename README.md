# Visual Cloud Platform — Frontend

A React and TypeScript single-page application for building and executing data-processing workflows. The current delivery covers CSV workflows and the static BE-11 research comparison. Image execution and BE-13 are deferred.

## Quick start (standalone demonstration)

Requirements: Node.js 24+ and npm. Run from the repository root.

```sh
npm ci
npm run check
npm run dev:mock -- --port 5174 --strictPort
```

Open [http://127.0.0.1:5174](http://127.0.0.1:5174). Sign in with the synthetic demo account `demo@example.test` / `demo-password` (mock mode only). The mock server uses [local fixtures](fixtures/README.md); processes, sessions and files are stored in memory. No backend services or cloud credentials are required.

## Application features

- Authentication and session management; workflow list, graph editor, versioned Save and reopen.
- CSV upload and validation, three forecast priorities, run submission, live status updates, metrics and download.
- Responsive desktop, tablet and phone layouts. Mobile supports saved-workflow execution, not full graph authoring.
- BE-11 aggregate research comparison and explicitly labeled mock demonstrations of future capabilities.

## Testing

Install Chromium before browser tests: `npx playwright install chromium`. Alternatively, set `VCP_CHROMIUM_EXECUTABLE` to an installed Chromium-compatible browser.

With mock mode running on port 5174:

```sh
VCP_TEST_URL=http://127.0.0.1:5174 node --test tests/components.test.mjs
VCP_TEST_URL=http://127.0.0.1:5174 node --test --test-name-pattern='a four-block graph saves and reopens' tests/workflows.test.mjs
npm run check
npm run build
```

For the complete regression, also start HTTP mode on port 5173 with the optional local API stack (see below), then:

```sh
VCP_TEST_URL=http://127.0.0.1:5174 VCP_HTTP_TEST_URL=http://127.0.0.1:5173 node --test --test-concurrency=1 tests/*.test.mjs
```

The verified full regression includes 38 checks: 3 component tests, 3 domain/contract tests and 32 browser checks. See [acceptance evidence and limitations](docs/ACCEPTANCE.md). The suite includes mock and HTTP capability checks; it is not a full live-backend regression.

## Real API mode (optional)

Copy [`.env.example`](.env.example) to `.env.local` and configure the public origins. Start the compatible [local API stack](docs/LOCAL-STACK.md) before launching:

```sh
npm run dev -- --port 5173 --strictPort
```

| Variable | Local service |
| --- | --- |
| `VITE_AUTH_ORIGIN` | `http://127.0.0.1:3000` |
| `VITE_WORKFLOWS_ORIGIN` | `http://127.0.0.1:3002` |
| `VITE_UPLOADS_ORIGIN` | `http://127.0.0.1:3003` |
| `VITE_RUNS_ORIGIN` | `http://127.0.0.1:3004` |

Keep service addresses and the UI on `127.0.0.1`; configure the backend's `APP_ORIGIN` to the exact UI origin. Do not put credentials in `VITE_*` variables, because they are embedded in client code. Restart Vite after changing environment variables.

`npm run build` creates the production bundle. `npm run preview` serves the build; the mock middleware is available only in the development server. For a shared HTTPS origin, set the four origins to empty strings before building and route `/api/v1` through the public gateway. See [API boundaries](docs/API.md) and [local stack](docs/LOCAL-STACK.md). No public deployment has been verified.

## Documentation

| Document | Contents |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | Technology choices, module boundaries and user flow |
| [API](docs/API.md) | Public endpoints, DTOs and capability gates |
| [Design](docs/DESIGN.md) | Figma reference, device mockups and reusable components |
| [Acceptance](docs/ACCEPTANCE.md) | Test results, adaptive UI evidence and scope limitations |
| [Local stack](docs/LOCAL-STACK.md) | Optional live API environment and deployment considerations |
| [Fixture provenance](fixtures/README.md) | Synthetic fixtures and static BE-11 data |
| [Public contracts](src/contracts/README.md) | Source revisions and wire types |
