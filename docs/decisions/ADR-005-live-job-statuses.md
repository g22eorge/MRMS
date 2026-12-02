# ADR-005: Which job statuses are live

## Context
`JobStatus` has 14 values. The code disagrees about which of them a job may
actually be in:

- The server's transition table (`app/(app)/jobs/[id]/actions.ts:369-382`) and
  its UI copy (`components/jobs/JobDetailTabs.tsx:785-800`) offer
  `PENDING_EXTERNAL_ASSIGNMENT`, `ASSIGNED_ONE_TIME_EXTERNAL`,
  `IN_EXTERNAL_REPAIR`, `WAITING_FOR_PARTS` and `RETURNED_FROM_EXTERNAL` as
  ordinary next steps.
- `lib/data-heal.ts:17-29` treats the same five as legacy. It runs nightly at
  02:30 (`scripts/scheduler.mjs:24`) across every org and moves the first two to
  `REFERRED` and the other three to `IN_REPAIR`, with no `JobStatusHistory` row,
  no audit entry and no client notification.
- `ACTIVE_JOB_STATUSES` (`lib/job-status.ts:47`) counts `IN_EXTERNAL_REPAIR` as
  active and leaves out `WAITING_FOR_PARTS`; `normalizeJobStatus` folds the
  external states into one UI stage.

Development data (imported production, read 2026-12-02): 13 recorded moves into
`WAITING_FOR_PARTS`, no job in it now; 5 jobs whose last recorded transition is
`WAITING_FOR_PARTS` (4) or `RETURNED_FROM_EXTERNAL` (1) are now `IN_REPAIR` with
nothing recording the change.

## Problem
Staff can put a job in a status that the system silently reverts overnight. The
client was told one status, the job shows another, and the history does not
explain why. Every list of "open" or "active" statuses has to guess which
definition applies.

## Options Considered
1. **The five are live.** Remove the status remap from data-heal. Count
   `WAITING_FOR_PARTS` as active. Keep `normalizeJobStatus` for display only.
2. **The five are legacy.** Remove them from the transition table and the UI,
   migrate existing rows once (with history rows), then stop data-heal
   remapping. Keep the enum values until no row uses them.
3. **Split:** keep `WAITING_FOR_PARTS` and `IN_EXTERNAL_REPAIR` live, retire the
   assignment states (`PENDING_EXTERNAL_ASSIGNMENT`, `ASSIGNED_ONE_TIME_EXTERNAL`)
   and `RETURNED_FROM_EXTERNAL`.

## Decision
Option 1: all five statuses are live. A status change made by maintenance code
must write `JobStatusHistory` and must not run cross-org without saying so.

## Consequences
- Done in `49ae244a`: data-heal no longer remaps statuses, and
  `ACTIVE_JOB_STATUSES` counts every status except DELIVERED, COMPLETED and
  CLOSED, so these jobs stay on dashboards and the client portal.
  `tests/unit/data-heal-statuses.test.ts` guards the first,
  `tests/unit/active-job-definition.test.ts` the second.
- `normalizeJobStatus` still folds the five into REFERRED / IN_REPAIR for
  display. It is a display grouping only and must not be used to write a
  status.
- Jobs already reset by earlier nightly runs are not restored: there is no
  record of which status each would hold now. Five are visible in the imported
  development data (last history row WAITING_FOR_PARTS or
  RETURNED_FROM_EXTERNAL, current status IN_REPAIR).
- This set becomes the single list the job lifecycle module (issue #9) owns;
  the hard-coded lists in about 40 files then read from it.

## Date
2026-12-02

## Status
ACCEPTED by owner 2026-12-02.
