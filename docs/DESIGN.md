# Product design and adaptive layouts

The interface uses a Graphite visual system: restrained neutral surfaces, consistent typographic hierarchy, and status colours paired with readable labels or icons. The layout prioritizes workflow authoring, execution decisions and observable results.

## Device variants

| Device | Layout |
| --- | --- |
| Desktop | Full workflow editor with navigation, operation palette, graph and properties inspector. |
| Tablet | Adapted editor and touch controls in portrait and landscape layouts. |
| Phone | Compact navigation and a saved-workflow flow for file selection, forecast, execution and result inspection. |

The same colours, type scale and interaction patterns are used across device variants. Loading, error, empty and completion states are included in the mockups.

## Design resources

- [Figma product design](https://www.figma.com/design/pQCJQJJGDuXXJqZWyRER9I/Visual-Cloud-Platform-%E2%80%94-Product-Design)
- [Desktop mockups](design/desktop-contact-sheet.png) (1440 × 900)
- [Phone mockups](design/mobile-contact-sheet.png) (390 × 844 and 360 × 800)
- [Tablet mockups](design/tablet-contact-sheet.png) (820 × 1180 and 1180 × 820)
- [Native Figma design package](design/native-figma-generator.zip): organized editable frame generator; 82 frames, 10 component sets, 83 variants and 37 local variables, plus 25 separate implementation evidence screenshots.

The online design reference and repository package are separate artifacts. The repository package includes tablet layouts; their import into the existing online file has not been verified. To open the editable package, extract it, start a blank Figma Desktop design file, import the supplied manifest under the Development plugin menu and run it. The resulting local design should be visually checked in Figma before sharing.

See [verification and acceptance](ACCEPTANCE.md) for responsive evidence and accessibility limitations.
