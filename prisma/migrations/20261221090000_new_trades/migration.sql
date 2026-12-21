-- New trades typed at sign up (lib/trades/new-trade). Additive only.
CREATE TYPE "TradeProfileStatus" AS ENUM ('HIDDEN', 'PUBLIC');

CREATE TABLE "TradeProfile" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "synonyms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "baseKey" TEXT NOT NULL,
    "words" JSONB NOT NULL,
    "stages" JSONB NOT NULL,
    "intakeFields" JSONB NOT NULL,
    "draftedBy" TEXT NOT NULL DEFAULT 'ai',
    "status" "TradeProfileStatus" NOT NULL DEFAULT 'HIDDEN',
    "uses" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "reviewedAt" TIMESTAMP(3),
    CONSTRAINT "TradeProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TradeProfile_slug_key" ON "TradeProfile"("slug");
CREATE INDEX "TradeProfile_status_idx" ON "TradeProfile"("status");

ALTER TABLE "Organization" ADD COLUMN "tradeWords" JSONB;
ALTER TABLE "Organization" ADD COLUMN "tradeProfileId" TEXT;
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_tradeProfileId_fkey" FOREIGN KEY ("tradeProfileId") REFERENCES "TradeProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
