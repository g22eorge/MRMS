# ADR-007: Who receives staff alerts, and what gates client messages

## Context
`lib/notifications/index.ts` decides recipients for dashboard alerts in two
different ways:

- `getUserPreferencesForRoles` (`index.ts:861`) targets ADMIN and OPS. It is
  used for status changes, approvals, estimates, timeline and delay notes.
- `notifyAdmins` (`index.ts:1086-1119`) targets ADMIN and MANAGER. It is used
  for payments, new jobs, payouts, repair requests, quotations, leads, stock,
  field visits, credit notes and refunds.
- `lib/queue/handlers/approval-reminder.ts:79` and
  `lib/commercial/payables-digest.ts:117` write `Notification` rows directly
  with their own rules.

Active users in the development data (2026-12-02): ADMIN 6, OPS 5, no MANAGER.
So OPS never receives payment, new-job or payout alerts.

Separately, when no `CommunicationPolicy` enables WhatsApp for a status, the
client's WhatsApp status update is sent only if some ADMIN/OPS user has
`whatsappEnabled` in their own preferences (`index.ts:247`). A staff member's
personal setting decides whether a client hears about their repair.

## Questions to decide
1. Which roles receive each alert type? Is one rule enough (for example
   "ADMIN, MANAGER and OPS, each filtered by their own preference")?
2. Should client messages be governed only by the org's `CommunicationPolicy`,
   with staff preferences affecting staff alerts only?

## Decision
OPEN. Awaiting owner decision. AGENTS.md currently describes the staff-preference
fallback as desired behaviour; changing it means updating that section too.

## Consequences
- Tracked in the GitHub issue for splitting `lib/notifications/index.ts`.
- The answer becomes the single recipient rule a staff-alerts module owns.

## Date
2026-12-02

## Status
PROPOSED (decision open).
