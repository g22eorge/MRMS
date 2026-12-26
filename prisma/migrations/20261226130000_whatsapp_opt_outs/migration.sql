-- Numbers that asked for no automatic WhatsApp (STOP), client or not.
CREATE TABLE "WhatsAppOptOut" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "stoppedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resumedAt" TIMESTAMP(3),
    CONSTRAINT "WhatsAppOptOut_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppOptOut_orgId_phone_key" ON "WhatsAppOptOut"("orgId", "phone");
ALTER TABLE "WhatsAppOptOut" ADD CONSTRAINT "WhatsAppOptOut_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
