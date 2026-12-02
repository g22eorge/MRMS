-- Conversation was scaffolding for a unified inbox that was never built: no
-- code reads or writes it. Refuses to run if the table holds rows, which the
-- app cannot have written.
DO $$
DECLARE
  n bigint;
BEGIN
  IF to_regclass('public."Conversation"') IS NOT NULL THEN
    SELECT count(*) INTO n FROM public."Conversation";
    IF n > 0 THEN
      RAISE EXCEPTION 'Refusing to drop "Conversation": it holds % row(s)', n;
    END IF;
  END IF;
END $$;

-- DropTable
DROP TABLE IF EXISTS "Conversation";
