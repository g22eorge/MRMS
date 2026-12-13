-- Invoicing is part of the free plan since 2026-12-13 (ADR-013). Businesses
-- already on that plan have it switched off, because it needed a paid plan, so
-- their receipts would not open. Switch it on for each of them, once. Rows are
-- only added. A business with no grants at all has every module already, and
-- giving it one would take the others away, so it is left alone.
WITH added AS (
  INSERT INTO "OrgModuleGrant" ("orgId", "module")
  SELECT o."id", 'INVOICING'::"OrgModule"
  FROM "Organization" o
  WHERE o."plan" = 'STARTER'
    AND EXISTS (SELECT 1 FROM "OrgModuleGrant" g WHERE g."orgId" = o."id")
  ON CONFLICT ("orgId", "module") DO NOTHING
  RETURNING "orgId"
)
INSERT INTO "SystemAuditEvent" ("id", "orgId", "entityType", "entityId", "action", "summary")
SELECT 'inv_' || md5(a."orgId" || ':free-plan-invoicing'), a."orgId", 'Organization', a."orgId",
  'MODULES_SWITCHED_ON', 'Invoicing switched on: it is now part of the free plan'
FROM added a;
