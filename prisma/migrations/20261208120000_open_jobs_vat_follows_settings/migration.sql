-- Repair VAT follows the business setting (owner 2026-12-08).
--
-- Every job used to be created charging VAT (the column defaults to true),
-- whatever the business chose under "VAT applies by default". New jobs now
-- take that setting. Here the open jobs (not finished, no invoice issued) are
-- put back to it. The bill is untouched: it is what the client pays, with any
-- VAT inside. Finished or invoiced jobs keep what their documents say.
--
-- Each job changed gets a line in its history, written as whoever created it.

CREATE TEMP TABLE vat_reset AS
SELECT j.id, j."orgId", j."createdById", j."vatApplicable" AS was,
       COALESCE((SELECT b."vatDefaultApplicable"
                   FROM "DocumentBrandingSettings" b
                  WHERE b."orgId" = j."orgId" OR b.id = j."orgId"
                  ORDER BY (b."orgId" = j."orgId") DESC
                  LIMIT 1), false) AS now_value
  FROM "Job" j
 WHERE j.status NOT IN ('COMPLETED', 'DELIVERED', 'CLOSED')
   AND NOT EXISTS (SELECT 1 FROM "Invoice" i WHERE i."jobId" = j.id AND i.status <> 'VOID');

DELETE FROM vat_reset WHERE was IS NOT DISTINCT FROM now_value;

UPDATE "Job" j SET "vatApplicable" = r.now_value
  FROM vat_reset r
 WHERE j.id = r.id;

INSERT INTO "AuditLog" (id, "jobId", "userId", action, detail, "orgId", "createdAt")
SELECT 'vatreset' || md5(r.id), r.id, r."createdById", 'JOB_UPDATED',
       json_build_object('vatApplicable', json_build_object('from', r.was, 'to', r.now_value),
                         'reason', 'VAT now follows the business setting (2026-12-08)')::text,
       r."orgId", now()
  FROM vat_reset r
 WHERE r."createdById" IS NOT NULL;
DROP TABLE vat_reset;
