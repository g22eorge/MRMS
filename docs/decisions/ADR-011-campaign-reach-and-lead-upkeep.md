# ADR-011: Who a campaign may reach, and leads that look after themselves

Date: 2026-12-06
Status: accepted (owner's decisions, asked before the build)

## Context

Campaigns could send WhatsApp only: SMS campaigns were recorded and never
sent, email campaigns had no Send button, the schedule date was saved and
ignored, and replies and opt-outs were ticked by hand. WhatsApp refuses a
business's own words to anyone who has not written in the last 24 hours, so
most of a campaign's contacts failed. Leads were reminded of nothing, went
stale only when someone said so, and carried a score nobody calculated.

## Decision

- One sender, `lib/campaigns/send.ts`, for the Send button and the schedule.
  Every message goes through the outbox. The outbox has an `SMS` channel.
- **Opt-out blocks campaigns only.** A reply of STOP sets
  `campaignOptOutAt` on the client and lead with that number; START clears
  it. Repair updates, invoices and receipts still reach them. Free text on
  WhatsApp ends with "Reply STOP to stop these offers." Marking a contact
  Opted out by hand does the same to the person.
  *Changed by the owner, 2026-12-26:* STOP in answer to an
  offer still stops offers only. STOP in answer to a repair or payment
  message, a second STOP, or STOP ALL stops everything the system sends by
  itself on WhatsApp; a person's reply and a document staff send still go.
  START undoes both. The numbers are in `WhatsAppOptOut`, client or not.
- **Outside the 24 hours, an approved template.** The organisation names a
  Meta marketing template (Settings, Notifications, WhatsApp) with two
  blanks: the name, then the message. Without one those contacts are left
  pending and listed with the reason. They are never marked sent.
- **A scheduled campaign is tried once.** `/api/cron/campaigns` runs every 15
  minutes; a due campaign leaves Draft before its first message, so a
  campaign that cannot send is not retried with a fresh pile of failures.
  The send time is read in the organisation's time zone.
- A reply within seven days of a campaign message marks the contact as
  having replied.
- **Leads.** `/api/cron/leads` runs each morning: each person gets one
  reminder of the leads due a follow-up that day, and an open lead with
  nothing recorded for 30 days and no follow-up ahead becomes Stale.
- **Interest is calculated, not stored.** `lib/leads/score.ts` works it out
  from the stage, how recently the lead was touched, whether a value is
  recorded and whether the follow-up is ahead or overdue, and shows Hot, Warm
  or Cold. `Lead.score` is left unused.

- **A campaign goes to a group** (`lib/campaigns/audience.ts`). Whatever the
  group, a person who opted out is never added and nobody is added twice.
  "Came in" means a job received or a sale that still stands. The count
  shown before adding is the number that would be added.
- **Only a draft can be changed.** The save checks the status in the same
  statement, so a send that starts meanwhile keeps the message it started
  with.
- **A test is the real message** (`lib/campaigns/message.ts` builds both). It
  goes through the outbox to a typed number or address, follows the same
  WhatsApp rule, and adds no contact. Ten tests in ten minutes for each
  person.
- **A lead import skips a phone number that is already a lead**, however it
  was typed, and says so line by line (`lib/import/leads.ts`). It takes
  someone who sees all sales; imported leads are assigned to nobody.
- **A source's win rate is won out of those decided** (won or lost). Open
  leads are left out of it, so a busy new source is not marked a poor one.

## Consequences

- The scheduler runs two more jobs. If it stops, scheduled campaigns do not
  go out and leads are not reminded.
- An SMS opt-out cannot be received: the SMS provider is send-only here, so
  an SMS carries no "Reply STOP" line. Someone who asks to stop is marked
  Opted out by hand.
- A campaign template is the business's to get approved in Meta. Until it is,
  WhatsApp campaigns reach only people who wrote that day.
