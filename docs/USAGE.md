# Using Visual Cloud Platform

The workspace is designed for repeatable file-processing tasks. A workflow describes how data should be processed; a run represents one execution of a particular version with a particular input.

## Create and save a workflow

1. Open **My workflows** and create a workflow on a desktop or tablet.
2. Add compatible operations from the editor palette. A CSV workflow may validate, filter, transform and export rows. When the session offers IMAGE, select the input kind before adding blocks, connect Resize to Export image, and set the format (PNG or JPEG), image dimensions and JPEG quality in the inspector.
3. Connect the operations in sequence and configure their parameters in the inspector.
4. Save the workflow. Validation identifies incomplete or incompatible graphs before they can be used.
5. Open the saved version to configure an execution. Editing a workflow does not modify an existing run's saved graph.

## Execute and monitor

1. Choose a compatible CSV or static PNG/JPEG (as advertised by the connected API), or a bundled CSV sample in the separate interactive demo. When JSON-to-CSV import is enabled for a CSV workflow, a JSON file may contain a nonempty array of flat objects with matching unique fields and string, finite number or boolean values. Both the source and converted CSV must fit the upload limit. The server converts the JSON before processing and outputs CSV, not a native JSON execution.
2. Review file validation and the available forecast estimates.
3. Select a priority (balanced, fastest or cheapest) and launch the workflow when eligible.
4. Observe the overall status and individual operation states. Open a block to inspect its details.
5. Download the result once it is available. If validation or execution fails, review the error and correct the input or workflow before trying again.

## Use the same workflow again

Open the saved workflow or select **New run** from a result. Choose a different compatible input and start a new execution. Each execution has its own identifier, status and output, while both executions can reference the same immutable workflow version.

```mermaid
flowchart LR
  A[Open workspace] --> B[Create or select workflow]
  B --> C[Saved version]
  C --> D[Choose input]
  D --> E{Input accepted?}
  E -->|No| F[Correct input]
  F --> D
  E -->|Yes| G[Compare priorities]
  G --> H[Launch]
  H --> I[Inspect run]
  I --> J{Succeeded?}
  J -->|Yes| K[Download result]
  J -->|No| L[Review failure]
  L --> D
  K -->|New input| D
```

The phone layout supports opening saved workflows, running them, and inspecting or downloading results. The full graph authoring environment is designed for larger screens.

## History and research

In connected mode, choose Run history from the actions menu of an active or archived workflow when the server advertises history support. Pages contain up to 50 runs; status and date filters apply to the currently loaded page. Open a row to inspect the exact run, then return to the workflow history. In connected mode, Research presents published CSV and IMAGE aggregate comparisons, with phases and sample sizes separated from the final full-cost B1 result. Individual historical trials are unavailable. The demo retains its explicitly labeled illustrative views. The demo also includes a registration preview and selected future input capabilities. Connected mode provides self-registration when the server enables it; use Create an account on the sign-in screen, confirm your email using the public link and then sign in. The independent password reset link is shown when advertised. The profile menu allows name/color edits only when the server permits them. These demonstration features are not a substitute for missing production API operations; see [API integration](API.md).


### Connected v2 workflow and run controls

Pin or unpin an available workflow through its card menu; use the pinned navigation independently of the active-library search. When management is enabled, rename a workflow without changing its saved graph, copy the selected version into a new workflow, or archive and restore it from the archive view. Archived items cannot be edited or launched until restored; choose Duplicate to create a separate active version 1 from the archived workflow’s latest published version. The original remains archived and its run records stay independent.

A recommendation badge is an advisory from the current forecast, not an automatic mode change. Preview eligible CSV or PNG/JPEG outputs using the eye action; larger or unsupported files retain download where authorized. A cancellation request appears only for eligible active runs. The interface shows Cancelling until the server confirms the final status, which may be Cancelled, Succeeded or Failed.

### Research: configuration behind each result

Open a B1 row for its per-mode sample size, policy version, planned UTC series
and fastest fixed baseline. Expand its evidence for the time and cost comparison,
published bounds and source group. **Export B1 results** includes these settings
for the current filter. An unreported cost bound is JSON `null`, not zero. B1
uses the published full-cost decision (six of eight); sensitivity analysis is a
separate calculation.

Under **Historical model**, choose the input, evaluation phase and workload,
then expand any execution mode. Its aggregate details and **Export comparison**
include that condition's settings. The historical CSV series used policy v3;
the later CSV S3 B1 control used v4. Do not mix the historical modeled costs
with full-cost bounds or calibration with evaluation.
