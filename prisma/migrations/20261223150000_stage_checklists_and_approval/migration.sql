-- A business's own job stages can carry a checklist and the client's
-- approval (lib/trades/stage-tools). Both null on every existing row, which
-- keeps the trade's own checklist and approval for that stage.
ALTER TABLE "OrgJobStage" ADD COLUMN "checklist" JSONB;
ALTER TABLE "OrgJobStage" ADD COLUMN "clientApproves" BOOLEAN;
