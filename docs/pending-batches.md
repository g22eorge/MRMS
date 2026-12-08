# Pending batches

What is left of the review in `docs/system-map.md`, as of 2026-12-08.
Batches 1 to 6 are done (see Progress there); batches 1 to 5 are deployed.

## Batch 6 (done, 2026-12-08)

Findings 7, 8, 26, 27 and 28, with the recommended option for 8, 26 and 28.
See Progress in `docs/system-map.md`.

## Batch 7 (not started)

| # | Finding | Kind |
| --- | --- | --- |
| 39 | Till sales cannot be voided though the app says to; there is no till close. | Workflow break |
| 43 | Module switches guard pages, not server actions or four API routes. | Security and tenancy |
| 45 | Campaigns ignore branches. | Security and tenancy |
| 46 | Workspace delete either fails or removes audit history. | Security and tenancy |

## Found along the way

- The edit window on the Expenses page (and anywhere else using
  `components/ui/EditDialog.tsx`) logs a React hydration error: the dialog
  renders through a portal on the client that the server cannot match.
  Harmless to the data, noisy in the console. Not yet in a batch.
