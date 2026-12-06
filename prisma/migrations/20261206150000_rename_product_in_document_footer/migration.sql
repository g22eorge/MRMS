-- The product is now called ValuDuka. New organisations get the new name in
-- the default document footer.
ALTER TABLE "DocumentBrandingSettings"
  ALTER COLUMN "footerText" SET DEFAULT 'Powered by ValuDuka — Eagle Info''s repair & business management platform. care.eagleinfosolutions.com';

-- An organisation that never changed its footer still has the old default,
-- word for word; give it the new one. A footer someone has edited is theirs
-- and is left exactly as it is.
UPDATE "DocumentBrandingSettings"
   SET "footerText" = 'Powered by ValuDuka — Eagle Info''s repair & business management platform. care.eagleinfosolutions.com'
 WHERE "footerText" = 'Powered by Duuka Pro Max — Eagle Info''s repair & business management platform. care.eagleinfosolutions.com';
