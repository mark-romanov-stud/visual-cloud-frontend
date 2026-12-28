# Visual regression and Figma comparison

The runner uses deterministic **HTTP fixtures against the local frontend**. It does not call staging, mutate a real account, execute a real workflow, or use credentials in screenshots. It covers the D/M01–33 state families listed by `npm run visual:inventory`. Desktop is 1440 × 900, tablet 834 × 1194, phone 390 × 844; both light and dark. Tablet is an adaptive check, not an asserted exact match to a desktop Figma export.

## Run

Start the regular (non-mock) dev server locally:

```sh
npm run dev -- --port 5173
```

In another terminal:

```sh
npm run visual:self-test
npm run visual:capture -- --states 01,06,14,17,21,22,26 --devices desktop,phone,tablet --themes dark,light
npm run visual:check -- --states 01,06,14,17,21,22,26 --devices desktop,phone,tablet --themes dark,light
```

With no selections the capture/check runs all 33 families for desktop and phone, in both themes (132 captures). Choose a smaller subset while implementing one ticket. Set `VCP_HTTP_TEST_URL` or `--url` for another local port. Set `VCP_CHROMIUM_EXECUTABLE` if you explicitly use a system Chromium binary; use the **same browser version, OS, fonts and architecture** when checking a reviewed baseline.

Chromium is launched in software rendering mode (`--disable-gpu --disable-gpu-compositing`) and those flags are recorded in the comparison environment. This avoids observed tiny Mac hardware-compositor edge variation without masking pixels or relaxing the comparator. Every capture waits for the semantic state, fonts, and two consecutive equal screenshots (with limited retries); animations and carets are disabled in screenshots, time is fixed within the fixture's valid forecast period, device scale is 1, locale is en-US and timezone is UTC. External requests are blocked and API calls are fulfilled by in-process fixtures. Unknown fixture routes are disclosed in the JSON report and state failures are not treated as captures. The exact RGBA comparator runs inside Chromium, compares dimensions and every color/alpha channel, and produces magenta changed pixels. No tolerance, screenshot count criterion, or network fallback is used. `visual:self-test` tests identical PNG, one changed pixel and dimensions.

Artifacts go to ignored `test-results/visual/<timestamp>-<mode>/report.html` plus JSON, actual, expected, and difference PNGs. Use `--output` to choose another output folder.

## Approve a regression golden only after review

Capture is not approval. Capture never writes into `tests/visual/goldens/`. A comparison with missing reviewed golden fails even when the actual screenshot was captured. A changed screenshot, damaged baseline, or different pinned fixture/browser environment fails. The golden manifest includes hash, clean source revision, and environment.

Review the candidate report against the correct Figma frame **and** actual functional requirements. Commit the source first; recapture the clean source (the candidate records whether the source was dirty). Only after explicit reviewer approval:

```sh
npm run visual:approve -- --candidate test-results/visual/<capture-run> --keys desktop-dark-01,phone-dark-01 --confirm-reviewed
```

This command copies **only the explicitly named successful captures** to the tracked golden directory and writes their metadata. An existing golden cannot be replaced without a separate explicit `--replace`. Review the PNG diff and git status before committing approved images. The default check reads the tracked golden directory; `--comparison-dir` can verify an isolated test golden directory without publishing or approving its contents.

## Figma is a separate visual authority

Export the actual approved D/M frame PNGs unchanged. Keep those reference PNGs separate from application regression goldens. The native FVA-00 exporter manifest is supported **directly**: keep the exact downloaded manifest and relative PNG filenames. The diagnostic report preserves requested/verified file key, page, export timestamp and manifest SHA-256, computes the PNG SHA-256 independently, and checks a native hash when provided. A missing native hash remains marked as missing; no source revision is inferred. Alternatively an explicitly normalized manual export manifest has this schema (relative filenames; each frame must be the actual export):

```json
{
  "source": "Figma file URL",
  "revision": "Figma revision or export checkpoint",
  "frames": [
    {"id":"D01","theme":"dark","file":"D01-dark.png","nodeId":"<actual node id>","name":"<actual frame name>","sha256":"<actual PNG SHA-256>"}
  ]
}
```

```sh
npm run visual:design -- --reference /path/to/figma-export/manifest.json --states 01 --devices desktop,phone --themes dark,light
```

Design comparison creates an independent diagnostic reference/actual/diff report, including actual frame node/name when given. It fails on missing requested Figma reference, incorrect reference hash or failing capture. **Pixel difference against Figma is not an acceptance test**: differences in API values, accessibility controls, textual content, browser rendering and Figma composition require human review. Review source measurements and explain functional deviations before approval. Exact screenshot regression is against reviewed actual application PNGs, not an imported Figma image.

## State-family limitations

The visual cases follow the approved FVA backlog and use existing local contracts. They never fake backend support. The reference export inventory may refine exact screen names or corresponding state interactions; update `states.mjs` accordingly before sign-off. Public verification/reset show the actual local form, not a delivered SES link. Historical workload is an aggregate because per-run research is unavailable. Running state is a deterministic fixture, and CSV preview uses real fixture bytes. Tablet captures verify layout but do not claim a matching source frame. Reference mapping notes are retained in each report.

### Reuse an existing clean capture for Figma diagnostics

Avoid rerunning the browser state matrix when the exact captured source version is the one you want to compare:

```sh
npm run visual:design -- --reference /path/to/figma-export/manifest.json --from-capture /path/to/clean-capture-run --states 01,06,14 --devices desktop,phone,tablet --themes dark,light
```

This does not need a local dev server. It validates the original clean source revision/tree and fixture bytes against Git, independently hashes the original report and every selected application PNG, rejects missing/failed/ambiguous entries or escaping paths, and retains the source environment/revision rather than claiming the current checkout was recaptured. A dirty source report is never eligible for reuse. Figma comparison remains diagnostic, not golden approval.
