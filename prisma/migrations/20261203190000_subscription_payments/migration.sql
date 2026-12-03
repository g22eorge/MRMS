-- One row per subscription payment that extended a plan, unique on the
-- provider's tracking id. Until now "already applied" was a single column on
-- the organisation holding the last tracking id only.
--
-- Additive: one new table. Each organisation's last applied tracking id is
-- copied in so it stays applied. No row is changed or deleted.
CREATE TABLE "SubscriptionPayment" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "orderTrackingId" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedAt" TIMESTAMP(3),

    CONSTRAINT "SubscriptionPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SubscriptionPayment_orderTrackingId_key" ON "SubscriptionPayment"("orderTrackingId");
CREATE INDEX "SubscriptionPayment_orgId_appliedAt_idx" ON "SubscriptionPayment"("orgId", "appliedAt");

ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "SubscriptionPayment" ("id", "orgId", "orderTrackingId", "plan", "periodStart", "periodEnd", "appliedAt")
SELECT 'sp_' || md5(o."flwSubscriptionId"), o.id, o."flwSubscriptionId", o.plan::text,
       coalesce(o."planRenewsAt", CURRENT_TIMESTAMP) - interval '1 month',
       coalesce(o."planRenewsAt", CURRENT_TIMESTAMP),
       coalesce(o."planRenewsAt", CURRENT_TIMESTAMP) - interval '1 month'
FROM "Organization" o
WHERE o."flwSubscriptionId" IS NOT NULL
ON CONFLICT ("orderTrackingId") DO NOTHING;
