# WhatsApp templates that carry the client links

Review finding 70, decided 2026-12-08: the rating, tracking and complaint links
travel as template fields. An approved Meta template sends only its own text and
fields, so links the app adds to the message body never reach the client. The
two templates below replace `job_status_update_v2` and `job_completed_v2`.

## How to put them in use

1. Submit each to Meta (WhatsApp Manager, Message templates, category Utility,
   language English) with the wording below. Meta numbers the fields `{{1}}`,
   `{{2}}`, ... in the order they appear.
2. When Meta approves one, open Settings > Notifications > Templates, edit the
   template with the same key, paste the app wording (the version with names in
   braces) and set the approved template name. The app sends the fields in the
   order the names appear in the wording, so keep the order the same as Meta's.
3. Until then the v2 templates keep sending, without the links.

A field with nothing to send (tracking links switched off for the business) goes
as a dash, because Meta refuses a message with an empty field.

## Status update: key `JOB_STATUS_UPDATE`, name `job_status_update_v3`

Sent on every client status change except completion and the outsourcing
statuses, which send nothing (finding 74).

App wording:

```
Hello {customerName},

Update on job {jobNumber}: {newStatusLabel}.

Track your repair: {trackingUrl}

Not happy with something? Tell us: {complaintUrl}

Eagle Info Solutions
```

Meta wording: the same with `{{1}}` customerName, `{{2}}` jobNumber,
`{{3}}` newStatusLabel, `{{4}}` trackingUrl, `{{5}}` complaintUrl.

## Repair done: key `JOB_COMPLETED`, name `job_completed_v3`

Sent when a job is Delivered or Completed. The v2 wording said "ready for
pickup, come and collect", which is wrong for a repair already handed back.

App wording:

```
Hello {customerName},

Job {jobNumber} is done. Thank you for choosing us.

How did we do? Rate the repair, it takes a few seconds: {ratingUrl}

Something not right? Tell us: {complaintUrl}

Eagle Info Solutions
```

Meta wording: `{{1}}` customerName, `{{2}}` jobNumber, `{{3}}` ratingUrl,
`{{4}}` complaintUrl.
