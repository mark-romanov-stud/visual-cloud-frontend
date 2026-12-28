# Optional local HTTP stack

The default development mock (`npm run dev:mock`) is independent of these services and renders the connected UI against local simulated contracts. `npm run dev:mock:legacy` retains the historical synthetic routes only for legacy regression. Neither sends email or requires a real backend. The separately published demo branch provides an interactive review environment. For real local CSV, use the versioned [backend Quick Start](https://github.com/andreikanavalausdc/visual-cloud-backend/tree/46a6bd5) and [executor repository](https://github.com/andreikanavalausdc/visual-cloud-executors/tree/5d9165a). Clone the sibling projects only if authorized to access them. Follow their own env examples and provisioning instructions, never commit env or private credentials.

The development mock supports the synthetic account `demo@example.test` / `demo-password` (local only; neither value is a real account credential).

The current mock uses the same routes, components, API services and response decoders as the connected frontend. It starts with four active CSV workflows (two pinned) and two archived workflows, plus an Image resize workflow when a supported local Chromium executable is available. Its CSV executor processes the actual sample input; downloads contain the computed bytes, not a preselected success fixture. Workflow management, profile and account changes remain in memory and reset on Vite restart. When local Chromium is available (or explicitly provided by `VCP_CHROMIUM_EXECUTABLE`), the mock advertises IMAGE and implements actual PNG/JPEG resize/export locally; invalid, animated and oversized inputs are rejected. IMAGE forecasts do not claim cloud measurements or prices. If no supported executable is available, the mock remains CSV-only; cancellation remains unavailable. Research uses the same published CSV/IMAGE aggregate evidence as the connected frontend.

For a registration or password-reset walkthrough, register an address in a reserved synthetic domain such as `review@example.invalid`. The mock never sends real email. In the same browser, open `/api/v1/mock/auth/mailbox?email=review@example.invalid` at the local Vite origin and use the relative verification or reset link returned in JSON. Access is isolated by an account session or private browser mailbox grant. These links only work against this local mock.

To verify the default mock against its actual HTTP server:

```sh
npm run dev:mock -- --port 5175 --strictPort
# another terminal:
VCP_MOCK_PARITY_URL=http://127.0.0.1:5175 node --test --test-concurrency=1 tests/parity/*.test.mjs
```

The parity browser tests never intercept local responses; they reject external requests. Historical synthetic UI paths remain isolated in the explicitly named legacy mode for existing regression compatibility, not the current development workflow.


Run backend from its checkout with `npm ci` and `npm run serve:all` after the documented local env and database setup; run executor per repo instructions (`npm ci`, `npm run build`, `npm run start:local`). The CSV local stack previously used Postgres 5434; Auth 3000, Users 3001 (internal), Workflows 3002, Uploads 3003, Runs 3004, executor 3005 (internal). Keep all on 127.0.0.1. Create a test account through authorized backend provisioning, or obtain it from the owner. Its credentials are not part of this repository.

Copy frontend .env.example to .env.local, set APP_ORIGIN on the backend to the exact frontend origin (http://127.0.0.1:5173 by default), then run the frontend in HTTP mode. The unauthed session GET should return 401 AUTH_REQUIRED. See [public API](API.md) and [README](../README.md).

Public deployment is separate. A shared HTTPS origin for SPA and /api/v1 is preferred for cookie/SSE behavior; proxy must not buffer SSE. A public endpoint must be provided by the backend deployment. No AWS credentials or cloud infrastructure are needed for the development mock.
