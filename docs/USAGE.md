# Using Visual Cloud Platform

The workspace is designed for repeatable file-processing tasks. A workflow describes how data should be processed; a run represents one execution of a particular version with a particular input.

## Create and save a workflow

1. Open **My workflows** and create a workflow on a desktop or tablet.
2. Add compatible operations from the editor palette. A CSV workflow may validate a required column, filter rows, transform a numeric value and export the result.
3. Connect the operations in sequence and configure their parameters in the inspector.
4. Save the workflow. Validation identifies incomplete or incompatible graphs before they can be used.
5. Open the saved version to configure an execution. Editing a workflow does not modify an existing run's saved graph.

## Execute and monitor

1. Choose a CSV file or a bundled sample in the separate interactive demo.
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

The demonstration includes a history view for inspecting previous executions and opening a run by its identifier. Research presents aggregate CSV experiment results with time and cost metrics separated from illustrative detail records. A preview of registration and selected future input capabilities is also included. These demonstration features are not a substitute for missing production API operations; see [API integration](API.md).
