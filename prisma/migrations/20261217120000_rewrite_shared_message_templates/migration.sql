-- Design review AH (2026-12-17): the shared default message templates (no
-- business of their own) were signed "Eagle Info Solutions" and were used by
-- every business without its own. They now name the sending business through
-- {companyName} and use the client words of the portal. Only shared rows still
-- carrying the old signature are rewritten; a business's own templates, and any
-- shared row edited since, are left alone. No row is added or removed.

UPDATE "CommunicationTemplate"
SET "label" = $t$Repair request confirmation$t$,
    "subject" = NULL,
    "body" = $t$Hi {customerName}, thank you for your repair request {requestNumber}.

We will contact you shortly about bringing the device in and how long the check will take.

{companyName}$t$,
    "variables" = $t$["companyName","customerName","requestNumber"]$t$,
    "updatedAt" = NOW()
WHERE "orgId" IS NULL
  AND "key" = $t$REPAIR_REQUEST_CONFIRMATION$t$
  AND "channel" = $t$WHATSAPP$t$::text::"OutboundMessageChannel"
  AND "body" LIKE '%Eagle Info Solutions%';

UPDATE "CommunicationTemplate"
SET "label" = $t$Repair request accepted$t$,
    "subject" = NULL,
    "body" = $t$Hi {customerName}, we can take your repair request {requestNumber}.
{preferredDropoffDateLine}

Bring the device in when it suits you.

{companyName}$t$,
    "variables" = $t$["companyName","customerName","preferredDropoffDateLine","requestNumber"]$t$,
    "updatedAt" = NOW()
WHERE "orgId" IS NULL
  AND "key" = $t$FRONT_DESK_APPROVED$t$
  AND "channel" = $t$WHATSAPP$t$::text::"OutboundMessageChannel"
  AND "body" LIKE '%Eagle Info Solutions%';

UPDATE "CommunicationTemplate"
SET "label" = $t$Repair request turned down$t$,
    "subject" = NULL,
    "body" = $t$Hi {customerName}, we are not able to take your repair request {requestNumber} at the moment.

Please contact us if you would like to know more.

{companyName}$t$,
    "variables" = $t$["companyName","customerName","requestNumber"]$t$,
    "updatedAt" = NOW()
WHERE "orgId" IS NULL
  AND "key" = $t$FRONT_DESK_REJECTED$t$
  AND "channel" = $t$WHATSAPP$t$::text::"OutboundMessageChannel"
  AND "body" LIKE '%Eagle Info Solutions%';

UPDATE "CommunicationTemplate"
SET "label" = $t$Job received$t$,
    "subject" = NULL,
    "body" = $t$Hi {customerName}, we have your device. Its job number is {jobNumber}.

We will message you as the repair moves on.

{companyName}$t$,
    "variables" = $t$["companyName","customerName","jobNumber"]$t$,
    "updatedAt" = NOW()
WHERE "orgId" IS NULL
  AND "key" = $t$JOB_CREATED$t$
  AND "channel" = $t$WHATSAPP$t$::text::"OutboundMessageChannel"
  AND "body" LIKE '%Eagle Info Solutions%';

UPDATE "CommunicationTemplate"
SET "label" = $t$Job completed$t$,
    "subject" = NULL,
    "body" = $t$Hi {customerName}, an update on your repair, job {jobNumber}: {newStatusLabel}.

Thank you for choosing us.

{companyName}$t$,
    "variables" = $t$["companyName","customerName","jobNumber","newStatusLabel"]$t$,
    "updatedAt" = NOW()
WHERE "orgId" IS NULL
  AND "key" = $t$JOB_COMPLETED$t$
  AND "channel" = $t$WHATSAPP$t$::text::"OutboundMessageChannel"
  AND "body" LIKE '%Eagle Info Solutions%';

UPDATE "CommunicationTemplate"
SET "label" = $t$Job status update (WhatsApp)$t$,
    "subject" = NULL,
    "body" = $t$Hi {customerName}, an update on your repair, job {jobNumber}: {newStatusLabel}.

{companyName}$t$,
    "variables" = $t$["companyName","customerName","jobNumber","newStatusLabel"]$t$,
    "updatedAt" = NOW()
WHERE "orgId" IS NULL
  AND "key" = $t$JOB_STATUS_UPDATE$t$
  AND "channel" = $t$WHATSAPP$t$::text::"OutboundMessageChannel"
  AND "body" LIKE '%Eagle Info Solutions%';

UPDATE "CommunicationTemplate"
SET "label" = $t$Job status update (email)$t$,
    "subject" = $t$Your repair, job {jobNumber}: {newStatusLabel}$t$,
    "body" = $t$Hi {customerName},

An update on your repair, job {jobNumber}: {newStatusLabel}.

{companyName}$t$,
    "variables" = $t$["companyName","customerName","jobNumber","newStatusLabel"]$t$,
    "updatedAt" = NOW()
WHERE "orgId" IS NULL
  AND "key" = $t$JOB_STATUS_UPDATE$t$
  AND "channel" = $t$EMAIL$t$::text::"OutboundMessageChannel"
  AND "body" LIKE '%Eagle Info Solutions%';

UPDATE "CommunicationTemplate"
SET "label" = $t$Ready for collection (reminder 1)$t$,
    "subject" = NULL,
    "body" = $t$Hi {customerName}, a reminder that your device (job {jobNumber}) is ready for collection.

{companyName}$t$,
    "variables" = $t$["companyName","customerName","jobNumber"]$t$,
    "updatedAt" = NOW()
WHERE "orgId" IS NULL
  AND "key" = $t$READY_FOR_PICKUP_NUDGE_1$t$
  AND "channel" = $t$WHATSAPP$t$::text::"OutboundMessageChannel"
  AND "body" LIKE '%Eagle Info Solutions%';

UPDATE "CommunicationTemplate"
SET "label" = $t$Ready for collection (reminder 2)$t$,
    "subject" = NULL,
    "body" = $t$Hi {customerName}, your device (job {jobNumber}) is still waiting for you to collect it.

If you would like it delivered, reply and we will arrange it.

{companyName}$t$,
    "variables" = $t$["companyName","customerName","jobNumber"]$t$,
    "updatedAt" = NOW()
WHERE "orgId" IS NULL
  AND "key" = $t$READY_FOR_PICKUP_NUDGE_2$t$
  AND "channel" = $t$WHATSAPP$t$::text::"OutboundMessageChannel"
  AND "body" LIKE '%Eagle Info Solutions%';
