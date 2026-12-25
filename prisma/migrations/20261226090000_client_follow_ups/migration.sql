-- Follow-up messages to clients a week and six months after a repair or a sale.
-- Off, and in preview, until an administrator turns them on.
ALTER TYPE "OutboundMessageType" ADD VALUE IF NOT EXISTS 'CLIENT_FOLLOW_UP';

CREATE TABLE "FollowUpSettings" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "dryRun" BOOLEAN NOT NULL DEFAULT true,
    "whatsAppApproved" BOOLEAN NOT NULL DEFAULT false,
    "minSaleAmount" INTEGER NOT NULL DEFAULT 100000,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FollowUpSettings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FollowUpSettings_orgId_key" ON "FollowUpSettings"("orgId");
ALTER TABLE "FollowUpSettings" ADD CONSTRAINT "FollowUpSettings_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
