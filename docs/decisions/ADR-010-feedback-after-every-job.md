# ADR-010: Feedback after every job, and what a rating leads to

Date: 2026-12-05
Status: accepted (owner's decisions, asked before the build)

## Context

Complaints were recorded but raised no alert, sent the client nothing and
collected no rating. The completion message carried a Google review link for
every client, happy or not.

## Decision

- When a job is completed the client message carries a link to rate it 1 to 5.
  The page takes no sign-in; the link carries a key derived from the job and
  the server's secret (`lib/feedback/token.ts`), so nothing is stored for it.
  One rating per job (`JobFeedback`).
- A 1 or 2 opens a complaint linked to the job. A 3 is recorded only.
- The public review link is offered on the thank-you page after a 4 or 5 and
  is no longer in the message. A template that still uses `{{reviewUrl}}`
  leads to the rating page.
- The client is told on WhatsApp when a complaint is received and when it is
  resolved. Both go through the outbox. They are sent even where the business
  has switched client WhatsApp updates off (changed 2026-12-06: that switch is
  for routine status updates).
- The resolved message asks whether it is settled, 1 to 5. A 1 or 2 reopens
  the complaint and alerts staff.
- Staff alerts go to the roles in ADR-007.

## Consequences

- Any new way of opening a complaint must call `complaintOpened`
  (`tests/unit/complaint-loop.test.ts` checks the three that exist).
- A client's rating and comment are client information: the job page shows
  them only to roles that see client messages, never to technicians.
- A complaint message outside WhatsApp's 24-hour window needs an approved
  Meta template to be delivered; without one the attempt is still recorded in
  the outbox as failed.
