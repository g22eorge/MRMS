-- Trade templates (lib/trades). Additive only: every existing business is a
-- repair business, and repair jobs keep a null stage and no intake details.
ALTER TABLE "Organization" ADD COLUMN "tradeKey" TEXT NOT NULL DEFAULT 'repair';

ALTER TABLE "Job" ADD COLUMN "stageKey" TEXT;
ALTER TABLE "Job" ADD COLUMN "intakeDetails" JSONB;

-- Intake answers kept for a client's next job (a tailor's measurements).
ALTER TABLE "Client" ADD COLUMN "tradeDetails" JSONB;

CREATE TABLE "OrgJobStage" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "clientLabel" TEXT NOT NULL,
    "phase" "JobStatus" NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrgJobStage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrgJobStage_orgId_key_key" ON "OrgJobStage"("orgId", "key");
CREATE INDEX "OrgJobStage_orgId_position_idx" ON "OrgJobStage"("orgId", "position");

ALTER TABLE "OrgJobStage" ADD CONSTRAINT "OrgJobStage_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
