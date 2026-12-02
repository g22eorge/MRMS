-- NotificationPreferences.whatsappEnabled was a staff member's personal
-- "WhatsApp Alerts" switch. It decided whether clients got WhatsApp status
-- updates until ADR-007 moved that to the org setting
-- Organization.clientStatusWhatsApp (migration
-- 20261202200000_org_client_status_whatsapp). Nothing has read it since, and
-- no staff alert is sent by WhatsApp, so dropping it loses only those unused
-- switch values: no row is removed or orphaned.
ALTER TABLE "NotificationPreferences" DROP COLUMN "whatsappEnabled";
