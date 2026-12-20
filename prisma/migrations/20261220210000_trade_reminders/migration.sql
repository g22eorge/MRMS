-- Trade gaps (lib/trades): service reminders and booked appointments. Additive only.
ALTER TYPE "OutboundMessageType" ADD VALUE IF NOT EXISTS 'SERVICE_REMINDER';
ALTER TYPE "OutboundMessageType" ADD VALUE IF NOT EXISTS 'APPOINTMENT_BOOKED';

-- A booked appointment on a job (a tailor's fitting), and the costs a business
-- pays for its client and passes on at cost (a clearing agent's duty and taxes).
ALTER TABLE "Job" ADD COLUMN "appointmentAt" TIMESTAMP(3);
ALTER TABLE "Job" ADD COLUMN "passThroughCosts" JSONB;
