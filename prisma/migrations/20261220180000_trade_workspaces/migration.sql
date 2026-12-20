-- Trade workspaces (lib/trades/workspace). Additive only.
ALTER TABLE "Job" ADD COLUMN "stageChecks" JSONB;

CREATE TABLE "OrgPriceItem" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT,
    "price" DECIMAL(18,2),
    "kind" TEXT NOT NULL DEFAULT 'SERVICE',
    "kitParts" JSONB,
    "position" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrgPriceItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OrgPriceItem_orgId_position_idx" ON "OrgPriceItem"("orgId", "position");

ALTER TABLE "OrgPriceItem" ADD CONSTRAINT "OrgPriceItem_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
