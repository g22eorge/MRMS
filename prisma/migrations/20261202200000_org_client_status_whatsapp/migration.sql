-- ADR-007: an org-level switch decides whether clients get WhatsApp status
-- updates, instead of staff members' personal notification preferences.
-- Additive with a default of true, which matches what every org has today
-- (each one has at least one ADMIN or OPS user with WhatsApp alerts on, the
-- old condition), so no client stops or starts receiving messages.
ALTER TABLE "Organization" ADD COLUMN "clientStatusWhatsApp" BOOLEAN NOT NULL DEFAULT true;
