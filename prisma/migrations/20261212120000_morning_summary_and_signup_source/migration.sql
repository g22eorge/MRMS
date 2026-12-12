-- The morning summary email: each administrator's switch, and the last day it
-- was sent to them so a second run the same day sends nothing.
ALTER TABLE "NotificationPreferences" ADD COLUMN "notifyMorningSummary" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "NotificationPreferences" ADD COLUMN "morningSummarySentOn" TEXT;

-- How a business heard about Duukar, asked at sign-up. Optional.
ALTER TABLE "Organization" ADD COLUMN "heardFrom" TEXT;
