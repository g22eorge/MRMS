-- New trades learn from the businesses using them (lib/trades/trade-learning). Additive only.
CREATE TYPE "TradeLearningStatus" AS ENUM ('GATHERING', 'APPLIED', 'WAITING', 'DISMISSED');

CREATE TABLE "TradeSuggestion" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TradeSuggestion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TradeSuggestion_profileId_orgId_field_fingerprint_key" ON "TradeSuggestion"("profileId", "orgId", "field", "fingerprint");
CREATE INDEX "TradeSuggestion_profileId_field_fingerprint_idx" ON "TradeSuggestion"("profileId", "field", "fingerprint");
ALTER TABLE "TradeSuggestion" ADD CONSTRAINT "TradeSuggestion_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "TradeProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TradeLearning" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "orgCount" INTEGER NOT NULL DEFAULT 0,
    "status" "TradeLearningStatus" NOT NULL DEFAULT 'GATHERING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    CONSTRAINT "TradeLearning_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TradeLearning_profileId_field_fingerprint_key" ON "TradeLearning"("profileId", "field", "fingerprint");
CREATE INDEX "TradeLearning_profileId_status_idx" ON "TradeLearning"("profileId", "status");
ALTER TABLE "TradeLearning" ADD CONSTRAINT "TradeLearning_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "TradeProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
