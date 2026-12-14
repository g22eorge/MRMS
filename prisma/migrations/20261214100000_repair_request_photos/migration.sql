-- Photos a client attaches to a repair request on the public form. They move
-- to the job when the request becomes one. A new table: nothing existing changes.
CREATE TABLE "RepairRequestPhoto" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "storageKey" TEXT,
    "mimeType" TEXT,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RepairRequestPhoto_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RepairRequestPhoto_requestId_uploadedAt_idx" ON "RepairRequestPhoto"("requestId", "uploadedAt");
CREATE INDEX "RepairRequestPhoto_orgId_idx" ON "RepairRequestPhoto"("orgId");
CREATE INDEX "RepairRequestPhoto_uploadedAt_idx" ON "RepairRequestPhoto"("uploadedAt");

ALTER TABLE "RepairRequestPhoto" ADD CONSTRAINT "RepairRequestPhoto_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "RepairRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
