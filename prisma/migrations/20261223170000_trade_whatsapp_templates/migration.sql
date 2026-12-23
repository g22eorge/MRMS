-- A business in a trade marks its trade's WhatsApp templates as approved by Meta.
ALTER TABLE "Organization" ADD COLUMN "tradeWhatsAppTemplates" BOOLEAN NOT NULL DEFAULT false;
