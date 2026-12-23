-- A garage emails its claim pack to the insurer through the outbox (lib/trades). Additive only.
ALTER TYPE "OutboundMessageType" ADD VALUE IF NOT EXISTS 'CLAIM_PACK_SENT';
