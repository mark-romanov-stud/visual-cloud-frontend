# FE2 workflow management (BE-14.3 / BE-14.4)

The connected workspace uses the workflow API with same-origin authenticated
requests. The existing mock-only rename/archive endpoints remain isolated in
demo mode; no new connected actions are simulated.

- The active library, pinned view, archived view, and sidebar have independent
  cursor chains. Only a card with an explicit boolean pin field can offer
  pin/unpin; the sidebar never displays unknown or non-pinned cards. It stops
  paging on missing pin metadata and revalidates on window focus.
- The owner-keyed workspace provider coordinates per-workflow mutation locks,
  optimistic pin overlays, rollback, and server revalidation. Rename and
  archive/restore use confirmed metadata and retain existing version summaries.
  Archiving removes the pin, and restoration does not reinstate it.
- Connected management is enabled only by the session's workflow_management
  capability. Archived items expose Restore and Duplicate (when a published version exists), not edit, launch or pin. Run history is available for owned active and archived workflows when the history capability is enabled.
  Direct saved editor and launch URLs check active metadata before loading a graph.
  Direct existing run links keep their original routing.
- Copy requires a saved immutable version. The original source version, name
  and request_key are durably claimed in the owner-scoped mutation journal
  before POST. Ambiguous results are reconciled via the existing save receipt
  endpoint; neither an early 404 nor a generic 400 can mint a new key, even
  on the first request while another tab may be retrying it. A conflicting retry retains its
  original intention; a stale dialog cannot silently adopt another receipt.
  Confirmed copies are active version 1 and do not inherit files, runs, or pins. The archived original remains archived with its existing history; no restore/rearchive is needed.

Local pure regression scenarios exercise strict wire pin metadata, independent
section/cursor parameters, cross-view metadata reconciliation, archival pin
semantics, duplicate-page filtering, and receipt recovery after a lost response,
conflict, invalid response, or concurrent retirement. The fixture-backed
browser scenarios additionally cover sidebar 50+1 traversal, optimistic
rollback, mobile pinned search/sort, owner switch, rename, copy retry,
archive/restore, and the legacy fallback. They require a working Playwright
Chromium and test against intercepted synthetic responses, not staging.
