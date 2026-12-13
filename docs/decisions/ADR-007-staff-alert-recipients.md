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
1. **Staff alerts** go to active ADMIN, MANAGER and OPS users, each filtered
   by their own notification preferences. One list, `ALERT_STAFF_ROLES`
   (done in `49ae244a`).
2. **Client WhatsApp updates** (status changes and approval requests) are an
   organisation setting, `Organization.clientStatusWhatsApp`, on by default,
   on Settings > Notifications > WhatsApp. Off sends none of them, whatever a
   `CommunicationPolicy` says. On, a policy that enables WhatsApp for a status
   picks the template and the ready-for-pickup nudges, and the built-in
   update is used otherwise. Staff preferences no longer affect clients, and
   the personal "WhatsApp Alerts" toggle is removed.
3. **A client's WhatsApp reply** (owner, 2026-12-08 and 2026-12-13) goes to the
   job's in-house technician and the front desk on the job's branch. Where no
   in-house technician has the job, no front desk covers its branch, or the
   reply matches no job, managers and
   administrators get it too. An outside technician never does. The front desk
   has the bell for this; it has no Notifications settings page, because the
   switches there are for alerts its role is not sent.
4. **A recurring invoice that waits** because the free plan's documents for the
   month are used (owner, 2026-12-13) is told to administrators, managers and
   finance, who can open Billing. Once for each due date and each new month it still
   waits, not daily. When there is room, each date it missed for that reason is
   raised as its own invoice (`RecurringInvoice.heldSince`, `heldUntil`); pausing it drops those dates.

## Consequences
- Migration `20261202200000_org_client_status_whatsapp` adds the column with
  a default of true. Every org in the imported data had at least one alert
  user with WhatsApp alerts on (the old condition), so no client stops or
  starts receiving messages when it deploys.
- `NotificationPreferences.whatsappEnabled` is no longer read. The column is
  kept for now; dropping it is a later, checked migration.
- `tests/unit/client-status-whatsapp.test.ts` guards the rule.
- AGENTS.md (Job Status And Desired Messaging Behavior) is updated to match.
- The staff-alerts module split in issue #14 owns rule 1.

## Date
2026-12-02

## Status
ACCEPTED by owner 2026-12-02.
