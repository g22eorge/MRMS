-- The free plan has no end date (ADR-013). Businesses already on it were given a
-- 30-day trial date at sign-up. Access no longer reads that date; clearing it
-- leaves them able to take the one free trial of a paid plan. Only the date is
-- cleared: no row, plan or status changes. A business that has had a trial, or
-- whose plan was changed by hand, keeps its date: it is the record of that.
UPDATE "Organization" o SET "trialEndsAt" = NULL
WHERE o."plan" = 'STARTER' AND o."billingStatus" = 'TRIALING'
  AND NOT EXISTS (
    SELECT 1 FROM "SystemAuditEvent" e
    WHERE e."orgId" = o."id" AND e."action" IN ('GROWTH_TRIAL_STARTED', 'ORG_PLAN_CHANGED')
  );
