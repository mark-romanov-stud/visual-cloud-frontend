# Design and device variants

[Visual Cloud Platform in Figma](https://www.figma.com/design/pQCJQJJGDuXXJqZWyRER9I/Visual-Cloud-Platform-%E2%80%94-Product-Design) is the existing online design reference; external viewer access and the import of newly generated tablet frames are not verified. Local native generator and visual previews are included as evidence below. They preserve the Graphite visual system and reusable components rather than implying a public Figma update.

- [Desktop mockups](design/desktop-contact-sheet.png) — 1440×900
- [Phone mockups](design/mobile-contact-sheet.png) — 390×844, 360×800
- [Tablet mockups](design/tablet-contact-sheet.png) — 820×1180 and 1180×820
- [Native Figma generator](design/native-figma-generator.zip) — English self-contained plugin kit, screen index and import instructions (82 frames; 10 component sets, 83 variants, 37 local variables; 26 local structural checks).

To import the local generator, unzip, open a **new empty** Figma Desktop design file, choose Plugins → Development → Import plugin from manifest and select manifest.json, then run the generator. It creates two pages (Workspace & prototype and Components); verify font layout and prototype behavior in the live editor and grant read access before submitting a Figma link. The local generator test is not a live Figma verification. If online sharing is unavailable, export a PDF from the actual imported design file.

The phone design is a saved-workflow flow, not full mobile graph authoring. Tablet editor, navigation and touch controls are adapted. See [acceptance evidence](ACCEPTANCE.md).
