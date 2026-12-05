-- A client's rating of a finished job, and the two message kinds the
-- complaint loop sends. Additive only: one new table, two new enum values.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'COMPLAINT_RECEIVED';
ALTER TYPE "OutboundMessageType" ADD VALUE IF NOT EXISTS 'COMPLAINT_UPDATE';

CREATE TABLE "JobFeedback" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "complaintId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobFeedback_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "JobFeedback_rating_check" CHECK ("rating" BETWEEN 1 AND 5)
);

CREATE UNIQUE INDEX "JobFeedback_jobId_key" ON "JobFeedback"("jobId");
CREATE UNIQUE INDEX "JobFeedback_complaintId_key" ON "JobFeedback"("complaintId");
CREATE INDEX "JobFeedback_orgId_createdAt_idx" ON "JobFeedback"("orgId", "createdAt");

ALTER TABLE "JobFeedback" ADD CONSTRAINT "JobFeedback_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JobFeedback" ADD CONSTRAINT "JobFeedback_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JobFeedback" ADD CONSTRAINT "JobFeedback_complaintId_fkey" FOREIGN KEY ("complaintId") REFERENCES "Complaint"("id") ON DELETE SET NULL ON UPDATE CASCADE;
