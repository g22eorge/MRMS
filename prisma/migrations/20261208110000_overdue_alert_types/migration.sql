-- The daily overdue check (/api/cron/overdue) alerts staff to repairs past
-- their promised time and purchase orders past their expected date. It
-- replaces the background worker's alerts, which never ran.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'JOB_OVERDUE';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PO_OVERDUE';
