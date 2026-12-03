-- PortalSession.token now holds the SHA-256 digest of the session token, not
-- the token itself. Sessions in progress carry on: the digest of each stored
-- token replaces it, and the application digests the cookie's token to look
-- it up.
--
-- Tokens are 48 hexadecimal characters and digests are 64, so the length test
-- makes this safe to run twice. No row is removed except sessions that have
-- already expired, which nothing can use.

DELETE FROM "PortalSession" WHERE "expiresAt" < now();

UPDATE "PortalSession"
SET "token" = encode(sha256(convert_to("token", 'UTF8')), 'hex')
WHERE length("token") = 48;

DO $$
DECLARE
  remaining integer;
BEGIN
  SELECT count(*) INTO remaining FROM "PortalSession" WHERE length("token") <> 64;
  IF remaining > 0 THEN
    RAISE EXCEPTION 'PortalSession: % row(s) hold a token of an unexpected length; stopping', remaining;
  END IF;
END $$;
