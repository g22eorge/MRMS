-- A Meta WhatsApp phone number id belongs to one organisation. Inbound
-- messages are routed to an organisation by it, and with only a plain index
-- two organisations could register the same id and the webhook would hand the
-- message to whichever row came back first.
--
-- An organisation with no Meta number (SMS-only settings) stored '' and now
-- stores NULL, which a unique index allows any number of.
--
-- Checked first: if two organisations already hold the same id, the migration
-- stops and changes nothing; one of them has to be corrected by hand.
DO $$
DECLARE bad integer;
BEGIN
  SELECT count(*) INTO bad FROM (
    SELECT "phoneNumberId" FROM "OrgWhatsAppConfig"
    WHERE "phoneNumberId" <> '' GROUP BY 1 HAVING count(*) > 1
  ) d;
  IF bad > 0 THEN
    RAISE EXCEPTION 'whatsapp_number_one_org: % phone number id(s) are registered to more than one organisation', bad;
  END IF;
END $$;

ALTER TABLE "OrgWhatsAppConfig" ALTER COLUMN "phoneNumberId" DROP NOT NULL;
UPDATE "OrgWhatsAppConfig" SET "phoneNumberId" = NULL WHERE btrim("phoneNumberId") = '';

DROP INDEX IF EXISTS "OrgWhatsAppConfig_phoneNumberId_idx";
CREATE UNIQUE INDEX "OrgWhatsAppConfig_phoneNumberId_key" ON "OrgWhatsAppConfig"("phoneNumberId");
