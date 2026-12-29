# Product design and adaptive layouts

Visual Cloud uses a Graphite design system with equivalent dark and light palettes, local Inter typography, shared semantic status and operation colours, and reusable controls. Theme selection follows the system preference initially and is persisted locally after a user changes it.

## Reference and scope

The current design authority is the native [Figma product design](https://www.figma.com/design/IMShhL3fzrFs9o2vAgQDfR/VCP?node-id=2-1121), specifically the Visual Cloud sections 00–07 (Foundations, Components, Authentication, Workspace, Workflow editor, Execution, Research and Mobile) and their Light variants. The D01–D33 and M01–M33 screen families cover the same product flows. Tablet behaviour adapts the design at intermediate widths.

| Device | Layout |
| --- | --- |
| Desktop | Expanded/collapsed workspace rail (218/64 px); focused editor, launch and run routes with graph and contextual inspector. |
| Tablet | Compact workspace rail at intermediate breakpoints; adaptive graph, contextual inspector and touch controls. |
| Phone | Bottom workspace navigation; focused routes use a vertical step chain and contextual controls without the persistent workspace dock. |

Both themes use the same component structure and interaction semantics. Screen content is driven by actual API capability, not by illustrative values in the design. Archived workflows are distinct from deletion; restore and Duplicate are supported when workflow management is enabled. Duplicate creates a separate active v1 from the archived published version without restoring the original. Unsaved editor changes remain local until saved; there is no separate public draft catalogue.

## Verification

Visual regression uses deterministic local HTTP fixtures and actual browser captures at 1440 × 900, 834 × 1194 and 390 × 844 in both themes. Reference comparisons require independently exported native Figma frames; a captured screenshot is not an approved baseline. See the [visual test instructions](../tests/visual/README.md) for capture, exact comparison, review and explicit golden approval. Functional and accessibility verification remains independent of image comparison. See [verification and acceptance](ACCEPTANCE.md) for previous measured evidence and limitations.

## Historical design resources

These resources document the earlier submission; they are retained for traceability and are not the current alignment authority:

- [Desktop mockups](design/desktop-contact-sheet.png)
- [Phone mockups](design/mobile-contact-sheet.png)
- [Tablet mockups](design/tablet-contact-sheet.png)
- [Previous native Figma generator](design/native-figma-generator.zip)
