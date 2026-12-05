-- Campaigns reach people by SMS and by an approved WhatsApp template, a
-- person can opt out of them, and staff are reminded of lead follow-ups.
-- Additive only: two enum values and five nullable columns.
ALTER TYPE "OutboundMessageChannel" ADD VALUE IF NOT EXISTS 'SMS';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'LEAD_FOLLOW_UP';

ALTER TABLE "Organization" ADD COLUMN "campaignWhatsAppTemplate" TEXT;
ALTER TABLE "Organization" ADD COLUMN "campaignWhatsAppTemplateLanguage" TEXT;
ALTER TABLE "Client" ADD COLUMN "campaignOptOutAt" TIMESTAMP(3);
ALTER TABLE "Lead" ADD COLUMN "campaignOptOutAt" TIMESTAMP(3);
