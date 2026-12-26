--
-- PostgreSQL database dump
--

\restrict TVxxfzWTEPN9BQIkk8WaGlvdXLbXxmvxfaFf7w7u2tTZT0GYcWjYL87yeXKG1gK

-- Dumped from database version 18.6
-- Dumped by pg_dump version 18.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

ALTER TABLE IF EXISTS ONLY public."WarrantyClaim" DROP CONSTRAINT IF EXISTS "WarrantyClaim_warrantyJobId_fkey";
ALTER TABLE IF EXISTS ONLY public."WarrantyClaim" DROP CONSTRAINT IF EXISTS "WarrantyClaim_originalJobId_fkey";
ALTER TABLE IF EXISTS ONLY public."WarrantyClaim" DROP CONSTRAINT IF EXISTS "WarrantyClaim_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."User" DROP CONSTRAINT IF EXISTS "User_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."User" DROP CONSTRAINT IF EXISTS "User_departmentId_fkey";
ALTER TABLE IF EXISTS ONLY public."User" DROP CONSTRAINT IF EXISTS "User_branchId_fkey";
ALTER TABLE IF EXISTS ONLY public."UserPermission" DROP CONSTRAINT IF EXISTS "UserPermission_userId_fkey";
ALTER TABLE IF EXISTS ONLY public."UserInvite" DROP CONSTRAINT IF EXISTS "UserInvite_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."UserInvite" DROP CONSTRAINT IF EXISTS "UserInvite_invitedById_fkey";
ALTER TABLE IF EXISTS ONLY public."UserGroup" DROP CONSTRAINT IF EXISTS "UserGroup_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."UserGroupPermission" DROP CONSTRAINT IF EXISTS "UserGroupPermission_groupId_fkey";
ALTER TABLE IF EXISTS ONLY public."UserGroupMember" DROP CONSTRAINT IF EXISTS "UserGroupMember_userId_fkey";
ALTER TABLE IF EXISTS ONLY public."UserGroupMember" DROP CONSTRAINT IF EXISTS "UserGroupMember_groupId_fkey";
ALTER TABLE IF EXISTS ONLY public."UserAccessAudit" DROP CONSTRAINT IF EXISTS "UserAccessAudit_targetUserId_fkey";
ALTER TABLE IF EXISTS ONLY public."UserAccessAudit" DROP CONSTRAINT IF EXISTS "UserAccessAudit_actorUserId_fkey";
ALTER TABLE IF EXISTS ONLY public."TechnicianPayout" DROP CONSTRAINT IF EXISTS "TechnicianPayout_recordedById_fkey";
ALTER TABLE IF EXISTS ONLY public."TechnicianPayout" DROP CONSTRAINT IF EXISTS "TechnicianPayout_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."TaxRate" DROP CONSTRAINT IF EXISTS "TaxRate_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Supplier" DROP CONSTRAINT IF EXISTS "Supplier_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."SupplierPayment" DROP CONSTRAINT IF EXISTS "SupplierPayment_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."SupplierPayment" DROP CONSTRAINT IF EXISTS "SupplierPayment_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."SupplierPayment" DROP CONSTRAINT IF EXISTS "SupplierPayment_billId_fkey";
ALTER TABLE IF EXISTS ONLY public."SupplierBill" DROP CONSTRAINT IF EXISTS "SupplierBill_supplierId_fkey";
ALTER TABLE IF EXISTS ONLY public."SupplierBill" DROP CONSTRAINT IF EXISTS "SupplierBill_poId_fkey";
ALTER TABLE IF EXISTS ONLY public."SupplierBill" DROP CONSTRAINT IF EXISTS "SupplierBill_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."SupplierBill" DROP CONSTRAINT IF EXISTS "SupplierBill_grnId_fkey";
ALTER TABLE IF EXISTS ONLY public."SupplierBill" DROP CONSTRAINT IF EXISTS "SupplierBill_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."SupplierBillItem" DROP CONSTRAINT IF EXISTS "SupplierBillItem_billId_fkey";
ALTER TABLE IF EXISTS ONLY public."StockTransfer" DROP CONSTRAINT IF EXISTS "StockTransfer_receivedById_fkey";
ALTER TABLE IF EXISTS ONLY public."StockTransfer" DROP CONSTRAINT IF EXISTS "StockTransfer_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."StockTransfer" DROP CONSTRAINT IF EXISTS "StockTransfer_dispatchedById_fkey";
ALTER TABLE IF EXISTS ONLY public."StockTransfer" DROP CONSTRAINT IF EXISTS "StockTransfer_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."StockTransfer" DROP CONSTRAINT IF EXISTS "StockTransfer_approvedById_fkey";
ALTER TABLE IF EXISTS ONLY public."StockTransferItem" DROP CONSTRAINT IF EXISTS "StockTransferItem_transferId_fkey";
ALTER TABLE IF EXISTS ONLY public."StockTransferItem" DROP CONSTRAINT IF EXISTS "StockTransferItem_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."StockCount" DROP CONSTRAINT IF EXISTS "StockCount_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."StockCount" DROP CONSTRAINT IF EXISTS "StockCount_locationId_fkey";
ALTER TABLE IF EXISTS ONLY public."StockCount" DROP CONSTRAINT IF EXISTS "StockCount_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."StockCount" DROP CONSTRAINT IF EXISTS "StockCount_approvedById_fkey";
ALTER TABLE IF EXISTS ONLY public."StockCountItem" DROP CONSTRAINT IF EXISTS "StockCountItem_stockCountId_fkey";
ALTER TABLE IF EXISTS ONLY public."StockCountItem" DROP CONSTRAINT IF EXISTS "StockCountItem_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."Session" DROP CONSTRAINT IF EXISTS "Session_userId_fkey";
ALTER TABLE IF EXISTS ONLY public."SalesTarget" DROP CONSTRAINT IF EXISTS "SalesTarget_userId_fkey";
ALTER TABLE IF EXISTS ONLY public."SalesTarget" DROP CONSTRAINT IF EXISTS "SalesTarget_setById_fkey";
ALTER TABLE IF EXISTS ONLY public."SalesTarget" DROP CONSTRAINT IF EXISTS "SalesTarget_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."SalesTarget" DROP CONSTRAINT IF EXISTS "SalesTarget_departmentId_fkey";
ALTER TABLE IF EXISTS ONLY public."SalesTarget" DROP CONSTRAINT IF EXISTS "SalesTarget_branchId_fkey";
ALTER TABLE IF EXISTS ONLY public."Sale" DROP CONSTRAINT IF EXISTS "Sale_posSessionId_fkey";
ALTER TABLE IF EXISTS ONLY public."Sale" DROP CONSTRAINT IF EXISTS "Sale_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Sale" DROP CONSTRAINT IF EXISTS "Sale_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."Sale" DROP CONSTRAINT IF EXISTS "Sale_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."Sale" DROP CONSTRAINT IF EXISTS "Sale_branchId_fkey";
ALTER TABLE IF EXISTS ONLY public."SaleItem" DROP CONSTRAINT IF EXISTS "SaleItem_saleId_fkey";
ALTER TABLE IF EXISTS ONLY public."SaleItem" DROP CONSTRAINT IF EXISTS "SaleItem_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."RepairRequest" DROP CONSTRAINT IF EXISTS "RepairRequest_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."RepairRequestSequence" DROP CONSTRAINT IF EXISTS "RepairRequestSequence_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Refund" DROP CONSTRAINT IF EXISTS "Refund_saleId_fkey";
ALTER TABLE IF EXISTS ONLY public."Refund" DROP CONSTRAINT IF EXISTS "Refund_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Refund" DROP CONSTRAINT IF EXISTS "Refund_invoiceId_fkey";
ALTER TABLE IF EXISTS ONLY public."Refund" DROP CONSTRAINT IF EXISTS "Refund_creditNoteId_fkey";
ALTER TABLE IF EXISTS ONLY public."Refund" DROP CONSTRAINT IF EXISTS "Refund_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."RecurringInvoice" DROP CONSTRAINT IF EXISTS "RecurringInvoice_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."RecurringInvoice" DROP CONSTRAINT IF EXISTS "RecurringInvoice_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."RecurringInvoice" DROP CONSTRAINT IF EXISTS "RecurringInvoice_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."RecurringInvoiceItem" DROP CONSTRAINT IF EXISTS "RecurringInvoiceItem_recurringInvoiceId_fkey";
ALTER TABLE IF EXISTS ONLY public."RecurringExpense" DROP CONSTRAINT IF EXISTS "RecurringExpense_supplierId_fkey";
ALTER TABLE IF EXISTS ONLY public."RecurringExpense" DROP CONSTRAINT IF EXISTS "RecurringExpense_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."RecurringExpense" DROP CONSTRAINT IF EXISTS "RecurringExpense_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."Receipt" DROP CONSTRAINT IF EXISTS "Receipt_saleId_fkey";
ALTER TABLE IF EXISTS ONLY public."Receipt" DROP CONSTRAINT IF EXISTS "Receipt_paymentId_fkey";
ALTER TABLE IF EXISTS ONLY public."Receipt" DROP CONSTRAINT IF EXISTS "Receipt_issuedById_fkey";
ALTER TABLE IF EXISTS ONLY public."Receipt" DROP CONSTRAINT IF EXISTS "Receipt_invoiceId_fkey";
ALTER TABLE IF EXISTS ONLY public."Receipt" DROP CONSTRAINT IF EXISTS "Receipt_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."Receipt" DROP CONSTRAINT IF EXISTS "Receipt_branchId_fkey";
ALTER TABLE IF EXISTS ONLY public."Quotation" DROP CONSTRAINT IF EXISTS "Quotation_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Quotation" DROP CONSTRAINT IF EXISTS "Quotation_leadId_fkey";
ALTER TABLE IF EXISTS ONLY public."Quotation" DROP CONSTRAINT IF EXISTS "Quotation_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."Quotation" DROP CONSTRAINT IF EXISTS "Quotation_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."Quotation" DROP CONSTRAINT IF EXISTS "Quotation_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."Quotation" DROP CONSTRAINT IF EXISTS "Quotation_approvedById_fkey";
ALTER TABLE IF EXISTS ONLY public."QuotationItem" DROP CONSTRAINT IF EXISTS "QuotationItem_quotationId_fkey";
ALTER TABLE IF EXISTS ONLY public."QuotationItem" DROP CONSTRAINT IF EXISTS "QuotationItem_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseRequest" DROP CONSTRAINT IF EXISTS "PurchaseRequest_supplierId_fkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseRequest" DROP CONSTRAINT IF EXISTS "PurchaseRequest_reviewedById_fkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseRequest" DROP CONSTRAINT IF EXISTS "PurchaseRequest_requestedById_fkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseRequest" DROP CONSTRAINT IF EXISTS "PurchaseRequest_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseRequest" DROP CONSTRAINT IF EXISTS "PurchaseRequest_convertedPoId_fkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseRequestItem" DROP CONSTRAINT IF EXISTS "PurchaseRequestItem_requestId_fkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseRequestItem" DROP CONSTRAINT IF EXISTS "PurchaseRequestItem_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseOrder" DROP CONSTRAINT IF EXISTS "PurchaseOrder_supplierId_fkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseOrder" DROP CONSTRAINT IF EXISTS "PurchaseOrder_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseOrderItem" DROP CONSTRAINT IF EXISTS "PurchaseOrderItem_poId_fkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseOrderItem" DROP CONSTRAINT IF EXISTS "PurchaseOrderItem_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."PosSession" DROP CONSTRAINT IF EXISTS "PosSession_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."PosSession" DROP CONSTRAINT IF EXISTS "PosSession_operatorId_fkey";
ALTER TABLE IF EXISTS ONLY public."PosSession" DROP CONSTRAINT IF EXISTS "PosSession_branchId_fkey";
ALTER TABLE IF EXISTS ONLY public."PortalUser" DROP CONSTRAINT IF EXISTS "PortalUser_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."PortalUser" DROP CONSTRAINT IF EXISTS "PortalUser_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."PortalUserClient" DROP CONSTRAINT IF EXISTS "PortalUserClient_portalUserId_fkey";
ALTER TABLE IF EXISTS ONLY public."PortalUserClient" DROP CONSTRAINT IF EXISTS "PortalUserClient_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."PortalSession" DROP CONSTRAINT IF EXISTS "PortalSession_portalUserId_fkey";
ALTER TABLE IF EXISTS ONLY public."Photo" DROP CONSTRAINT IF EXISTS "Photo_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."Payment" DROP CONSTRAINT IF EXISTS "Payment_saleId_fkey";
ALTER TABLE IF EXISTS ONLY public."Payment" DROP CONSTRAINT IF EXISTS "Payment_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Payment" DROP CONSTRAINT IF EXISTS "Payment_invoiceId_fkey";
ALTER TABLE IF EXISTS ONLY public."Payment" DROP CONSTRAINT IF EXISTS "Payment_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."PaymentReminderSettings" DROP CONSTRAINT IF EXISTS "PaymentReminderSettings_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."PaymentAllocation" DROP CONSTRAINT IF EXISTS "PaymentAllocation_paymentId_fkey";
ALTER TABLE IF EXISTS ONLY public."Part" DROP CONSTRAINT IF EXISTS "Part_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."PartStockTransaction" DROP CONSTRAINT IF EXISTS "PartStockTransaction_saleId_fkey";
ALTER TABLE IF EXISTS ONLY public."PartStockTransaction" DROP CONSTRAINT IF EXISTS "PartStockTransaction_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."PartStockTransaction" DROP CONSTRAINT IF EXISTS "PartStockTransaction_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."PartStockTransaction" DROP CONSTRAINT IF EXISTS "PartStockTransaction_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."PartReservation" DROP CONSTRAINT IF EXISTS "PartReservation_reservedById_fkey";
ALTER TABLE IF EXISTS ONLY public."PartReservation" DROP CONSTRAINT IF EXISTS "PartReservation_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."PartReservation" DROP CONSTRAINT IF EXISTS "PartReservation_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."PartLocationStock" DROP CONSTRAINT IF EXISTS "PartLocationStock_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."OutboundMessage" DROP CONSTRAINT IF EXISTS "OutboundMessage_repairRequestId_fkey";
ALTER TABLE IF EXISTS ONLY public."OutboundMessage" DROP CONSTRAINT IF EXISTS "OutboundMessage_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."OutboundMessage" DROP CONSTRAINT IF EXISTS "OutboundMessage_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."OutboundMessage" DROP CONSTRAINT IF EXISTS "OutboundMessage_invoiceId_fkey";
ALTER TABLE IF EXISTS ONLY public."OutboundMessage" DROP CONSTRAINT IF EXISTS "OutboundMessage_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."OrgModuleGrant" DROP CONSTRAINT IF EXISTS "OrgModuleGrant_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."OneTimeExternalTechAssignment" DROP CONSTRAINT IF EXISTS "OneTimeExternalTechAssignment_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."Notification" DROP CONSTRAINT IF EXISTS "Notification_userId_fkey";
ALTER TABLE IF EXISTS ONLY public."Notification" DROP CONSTRAINT IF EXISTS "Notification_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Notification" DROP CONSTRAINT IF EXISTS "Notification_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."NotificationPreferences" DROP CONSTRAINT IF EXISTS "NotificationPreferences_userId_fkey";
ALTER TABLE IF EXISTS ONLY public."Lead" DROP CONSTRAINT IF EXISTS "Lead_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Lead" DROP CONSTRAINT IF EXISTS "Lead_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."Lead" DROP CONSTRAINT IF EXISTS "Lead_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."Lead" DROP CONSTRAINT IF EXISTS "Lead_branchId_fkey";
ALTER TABLE IF EXISTS ONLY public."Lead" DROP CONSTRAINT IF EXISTS "Lead_assignedToId_fkey";
ALTER TABLE IF EXISTS ONLY public."LeadActivity" DROP CONSTRAINT IF EXISTS "LeadActivity_userId_fkey";
ALTER TABLE IF EXISTS ONLY public."LeadActivity" DROP CONSTRAINT IF EXISTS "LeadActivity_leadId_fkey";
ALTER TABLE IF EXISTS ONLY public."JournalLine" DROP CONSTRAINT IF EXISTS "JournalLine_journalEntryId_fkey";
ALTER TABLE IF EXISTS ONLY public."JournalLine" DROP CONSTRAINT IF EXISTS "JournalLine_accountId_fkey";
ALTER TABLE IF EXISTS ONLY public."JournalEntry" DROP CONSTRAINT IF EXISTS "JournalEntry_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."JournalEntry" DROP CONSTRAINT IF EXISTS "JournalEntry_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."Job" DROP CONSTRAINT IF EXISTS "Job_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Job" DROP CONSTRAINT IF EXISTS "Job_externalPaidById_fkey";
ALTER TABLE IF EXISTS ONLY public."Job" DROP CONSTRAINT IF EXISTS "Job_deviceId_fkey";
ALTER TABLE IF EXISTS ONLY public."Job" DROP CONSTRAINT IF EXISTS "Job_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."Job" DROP CONSTRAINT IF EXISTS "Job_clientPaidById_fkey";
ALTER TABLE IF EXISTS ONLY public."Job" DROP CONSTRAINT IF EXISTS "Job_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."Job" DROP CONSTRAINT IF EXISTS "Job_branchId_fkey";
ALTER TABLE IF EXISTS ONLY public."Job" DROP CONSTRAINT IF EXISTS "Job_assignedToId_fkey";
ALTER TABLE IF EXISTS ONLY public."Invoice" DROP CONSTRAINT IF EXISTS "Invoice_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Invoice" DROP CONSTRAINT IF EXISTS "Invoice_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."Invoice" DROP CONSTRAINT IF EXISTS "Invoice_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."InvoiceLine" DROP CONSTRAINT IF EXISTS "InvoiceLine_invoiceId_fkey";
ALTER TABLE IF EXISTS ONLY public."InvoiceAttachment" DROP CONSTRAINT IF EXISTS "InvoiceAttachment_uploadedById_fkey";
ALTER TABLE IF EXISTS ONLY public."InvoiceAttachment" DROP CONSTRAINT IF EXISTS "InvoiceAttachment_invoiceId_fkey";
ALTER TABLE IF EXISTS ONLY public."InboundMessage" DROP CONSTRAINT IF EXISTS "InboundMessage_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."InboundMessage" DROP CONSTRAINT IF EXISTS "InboundMessage_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."InboundMessage" DROP CONSTRAINT IF EXISTS "InboundMessage_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."GoodsReceived" DROP CONSTRAINT IF EXISTS "GoodsReceived_supplierId_fkey";
ALTER TABLE IF EXISTS ONLY public."GoodsReceived" DROP CONSTRAINT IF EXISTS "GoodsReceived_poId_fkey";
ALTER TABLE IF EXISTS ONLY public."GoodsReceived" DROP CONSTRAINT IF EXISTS "GoodsReceived_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."GoodsReceived" DROP CONSTRAINT IF EXISTS "GoodsReceived_locationId_fkey";
ALTER TABLE IF EXISTS ONLY public."GoodsReceived" DROP CONSTRAINT IF EXISTS "GoodsReceived_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."GoodsReceivedItem" DROP CONSTRAINT IF EXISTS "GoodsReceivedItem_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."GoodsReceivedItem" DROP CONSTRAINT IF EXISTS "GoodsReceivedItem_grnId_fkey";
ALTER TABLE IF EXISTS ONLY public."FieldVisit" DROP CONSTRAINT IF EXISTS "FieldVisit_scheduledById_fkey";
ALTER TABLE IF EXISTS ONLY public."FieldVisit" DROP CONSTRAINT IF EXISTS "FieldVisit_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."FieldVisit" DROP CONSTRAINT IF EXISTS "FieldVisit_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."FieldVisit" DROP CONSTRAINT IF EXISTS "FieldVisit_branchId_fkey";
ALTER TABLE IF EXISTS ONLY public."FieldVisit" DROP CONSTRAINT IF EXISTS "FieldVisit_assignedToId_fkey";
ALTER TABLE IF EXISTS ONLY public."Expense" DROP CONSTRAINT IF EXISTS "Expense_supplierId_fkey";
ALTER TABLE IF EXISTS ONLY public."Expense" DROP CONSTRAINT IF EXISTS "Expense_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Expense" DROP CONSTRAINT IF EXISTS "Expense_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."Expense" DROP CONSTRAINT IF EXISTS "Expense_branchId_fkey";
ALTER TABLE IF EXISTS ONLY public."ExpensePayment" DROP CONSTRAINT IF EXISTS "ExpensePayment_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."ExpensePayment" DROP CONSTRAINT IF EXISTS "ExpensePayment_expenseId_fkey";
ALTER TABLE IF EXISTS ONLY public."ExpensePayment" DROP CONSTRAINT IF EXISTS "ExpensePayment_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."DocumentBrandingSettings" DROP CONSTRAINT IF EXISTS "DocumentBrandingSettings_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Device" DROP CONSTRAINT IF EXISTS "Device_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Device" DROP CONSTRAINT IF EXISTS "Device_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."Department" DROP CONSTRAINT IF EXISTS "Department_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."DeliveryNote" DROP CONSTRAINT IF EXISTS "DeliveryNote_saleId_fkey";
ALTER TABLE IF EXISTS ONLY public."DeliveryNote" DROP CONSTRAINT IF EXISTS "DeliveryNote_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."DeliveryNote" DROP CONSTRAINT IF EXISTS "DeliveryNote_invoiceId_fkey";
ALTER TABLE IF EXISTS ONLY public."DeliveryNote" DROP CONSTRAINT IF EXISTS "DeliveryNote_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."DeliveryNoteItem" DROP CONSTRAINT IF EXISTS "DeliveryNoteItem_saleItemId_fkey";
ALTER TABLE IF EXISTS ONLY public."DeliveryNoteItem" DROP CONSTRAINT IF EXISTS "DeliveryNoteItem_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."DeliveryNoteItem" DROP CONSTRAINT IF EXISTS "DeliveryNoteItem_deliveryNoteId_fkey";
ALTER TABLE IF EXISTS ONLY public."CreditNote" DROP CONSTRAINT IF EXISTS "CreditNote_saleId_fkey";
ALTER TABLE IF EXISTS ONLY public."CreditNote" DROP CONSTRAINT IF EXISTS "CreditNote_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."CreditNote" DROP CONSTRAINT IF EXISTS "CreditNote_itemsReceivedBackById_fkey";
ALTER TABLE IF EXISTS ONLY public."CreditNote" DROP CONSTRAINT IF EXISTS "CreditNote_invoiceId_fkey";
ALTER TABLE IF EXISTS ONLY public."CreditNote" DROP CONSTRAINT IF EXISTS "CreditNote_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."CreditNoteItem" DROP CONSTRAINT IF EXISTS "CreditNoteItem_partId_fkey";
ALTER TABLE IF EXISTS ONLY public."CreditNoteItem" DROP CONSTRAINT IF EXISTS "CreditNoteItem_creditNoteId_fkey";
ALTER TABLE IF EXISTS ONLY public."Complaint" DROP CONSTRAINT IF EXISTS "Complaint_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Complaint" DROP CONSTRAINT IF EXISTS "Complaint_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."Complaint" DROP CONSTRAINT IF EXISTS "Complaint_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."Complaint" DROP CONSTRAINT IF EXISTS "Complaint_assignedToId_fkey";
ALTER TABLE IF EXISTS ONLY public."CommunicationTemplate" DROP CONSTRAINT IF EXISTS "CommunicationTemplate_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."CommunicationPolicy" DROP CONSTRAINT IF EXISTS "CommunicationPolicy_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Client" DROP CONSTRAINT IF EXISTS "Client_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."ClientNote" DROP CONSTRAINT IF EXISTS "ClientNote_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."ClientNote" DROP CONSTRAINT IF EXISTS "ClientNote_authorId_fkey";
ALTER TABLE IF EXISTS ONLY public."ChartOfAccount" DROP CONSTRAINT IF EXISTS "ChartOfAccount_parentId_fkey";
ALTER TABLE IF EXISTS ONLY public."ChartOfAccount" DROP CONSTRAINT IF EXISTS "ChartOfAccount_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Campaign" DROP CONSTRAINT IF EXISTS "Campaign_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."Campaign" DROP CONSTRAINT IF EXISTS "Campaign_createdById_fkey";
ALTER TABLE IF EXISTS ONLY public."CampaignContact" DROP CONSTRAINT IF EXISTS "CampaignContact_leadId_fkey";
ALTER TABLE IF EXISTS ONLY public."CampaignContact" DROP CONSTRAINT IF EXISTS "CampaignContact_clientId_fkey";
ALTER TABLE IF EXISTS ONLY public."CampaignContact" DROP CONSTRAINT IF EXISTS "CampaignContact_campaignId_fkey";
ALTER TABLE IF EXISTS ONLY public."Branch" DROP CONSTRAINT IF EXISTS "Branch_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."BankTransaction" DROP CONSTRAINT IF EXISTS "BankTransaction_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."BankTransaction" DROP CONSTRAINT IF EXISTS "BankTransaction_bankAccountId_fkey";
ALTER TABLE IF EXISTS ONLY public."BankAccount" DROP CONSTRAINT IF EXISTS "BankAccount_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."AuditLog" DROP CONSTRAINT IF EXISTS "AuditLog_userId_fkey";
ALTER TABLE IF EXISTS ONLY public."AuditLog" DROP CONSTRAINT IF EXISTS "AuditLog_orgId_fkey";
ALTER TABLE IF EXISTS ONLY public."AuditLog" DROP CONSTRAINT IF EXISTS "AuditLog_jobId_fkey";
ALTER TABLE IF EXISTS ONLY public."Account" DROP CONSTRAINT IF EXISTS "Account_userId_fkey";
DROP INDEX IF EXISTS public."WarrantyClaim_warrantyJobId_idx";
DROP INDEX IF EXISTS public."WarrantyClaim_originalJobId_idx";
DROP INDEX IF EXISTS public."WarrantyClaim_orgId_status_openedAt_idx";
DROP INDEX IF EXISTS public."User_orgId_idx";
DROP INDEX IF EXISTS public."User_email_key";
DROP INDEX IF EXISTS public."User_departmentId_idx";
DROP INDEX IF EXISTS public."User_branchId_idx";
DROP INDEX IF EXISTS public."UserPermission_userId_permission_key";
DROP INDEX IF EXISTS public."UserPermission_permission_idx";
DROP INDEX IF EXISTS public."UserInvite_token_key";
DROP INDEX IF EXISTS public."UserInvite_token_idx";
DROP INDEX IF EXISTS public."UserInvite_orgId_idx";
DROP INDEX IF EXISTS public."UserInvite_email_orgId_idx";
DROP INDEX IF EXISTS public."UserGroup_orgId_name_key";
DROP INDEX IF EXISTS public."UserGroup_orgId_createdAt_idx";
DROP INDEX IF EXISTS public."UserGroupPermission_permission_idx";
DROP INDEX IF EXISTS public."UserGroupPermission_groupId_permission_key";
DROP INDEX IF EXISTS public."UserGroupMember_userId_idx";
DROP INDEX IF EXISTS public."UserGroupMember_groupId_userId_key";
DROP INDEX IF EXISTS public."UserAccessAudit_targetUserId_createdAt_idx";
DROP INDEX IF EXISTS public."UserAccessAudit_actorUserId_createdAt_idx";
DROP INDEX IF EXISTS public."TechnicianPayout_orgId_paidAt_idx";
DROP INDEX IF EXISTS public."TechnicianPayout_jobId_idx";
DROP INDEX IF EXISTS public."TaxRate_orgId_idx";
DROP INDEX IF EXISTS public."TaxRate_orgId_code_key";
DROP INDEX IF EXISTS public."SystemAuditEvent_orgId_createdAt_idx";
DROP INDEX IF EXISTS public."SystemAuditEvent_entityType_entityId_createdAt_idx";
DROP INDEX IF EXISTS public."SystemAuditEvent_actorUserId_createdAt_idx";
DROP INDEX IF EXISTS public."SystemAnnouncement_isActive_startsAt_endsAt_idx";
DROP INDEX IF EXISTS public."Supplier_orgId_idx";
DROP INDEX IF EXISTS public."SupplierPrice_partId_validFrom_idx";
DROP INDEX IF EXISTS public."SupplierPrice_orgId_supplierId_validFrom_idx";
DROP INDEX IF EXISTS public."SupplierPayment_orgId_paidAt_idx";
DROP INDEX IF EXISTS public."SupplierPayment_billId_idx";
DROP INDEX IF EXISTS public."SupplierBill_supplierId_idx";
DROP INDEX IF EXISTS public."SupplierBill_poId_idx";
DROP INDEX IF EXISTS public."SupplierBill_orgId_status_idx";
DROP INDEX IF EXISTS public."SupplierBill_orgId_issuedAt_idx";
DROP INDEX IF EXISTS public."SupplierBill_grnId_idx";
DROP INDEX IF EXISTS public."SupplierBill_billNumber_key";
DROP INDEX IF EXISTS public."SupplierBillItem_billId_idx";
DROP INDEX IF EXISTS public."StockTransfer_transferNumber_key";
DROP INDEX IF EXISTS public."StockTransfer_toLocationId_idx";
DROP INDEX IF EXISTS public."StockTransfer_orgId_status_createdAt_idx";
DROP INDEX IF EXISTS public."StockTransfer_fromLocationId_idx";
DROP INDEX IF EXISTS public."StockTransferItem_transferId_idx";
DROP INDEX IF EXISTS public."StockTransferItem_partId_idx";
DROP INDEX IF EXISTS public."StockLocation_orgId_code_key";
DROP INDEX IF EXISTS public."StockLocation_orgId_branchId_isActive_idx";
DROP INDEX IF EXISTS public."StockCount_orgId_status_countedAt_idx";
DROP INDEX IF EXISTS public."StockCount_locationId_idx";
DROP INDEX IF EXISTS public."StockCount_countNumber_key";
DROP INDEX IF EXISTS public."StockCountItem_stockCountId_idx";
DROP INDEX IF EXISTS public."StockCountItem_partId_idx";
DROP INDEX IF EXISTS public."SmsUsage_year_month_idx";
DROP INDEX IF EXISTS public."Session_token_key";
DROP INDEX IF EXISTS public."SalesTarget_userId_idx";
DROP INDEX IF EXISTS public."SalesTarget_orgId_userId_period_key";
DROP INDEX IF EXISTS public."SalesTarget_orgId_period_idx";
DROP INDEX IF EXISTS public."SalesTarget_entityType_period_periodLabel_idx";
DROP INDEX IF EXISTS public."SalesTarget_departmentId_idx";
DROP INDEX IF EXISTS public."SalesTarget_branchId_idx";
DROP INDEX IF EXISTS public."Sale_saleNumber_key";
DROP INDEX IF EXISTS public."Sale_posSessionId_idx";
DROP INDEX IF EXISTS public."Sale_orgId_status_idx";
DROP INDEX IF EXISTS public."Sale_orgId_createdAt_idx";
DROP INDEX IF EXISTS public."Sale_clientId_idx";
DROP INDEX IF EXISTS public."Sale_branchId_idx";
DROP INDEX IF EXISTS public."SaleItem_saleId_idx";
DROP INDEX IF EXISTS public."SaleItem_partId_idx";
DROP INDEX IF EXISTS public."RepairTask_orgId_jobId_status_idx";
DROP INDEX IF EXISTS public."RepairTask_assignedToId_status_dueAt_idx";
DROP INDEX IF EXISTS public."RepairRequest_requestStatus_createdAt_idx";
DROP INDEX IF EXISTS public."RepairRequest_requestNumber_key";
DROP INDEX IF EXISTS public."RepairRequest_phone_idx";
DROP INDEX IF EXISTS public."RepairRequest_orgId_createdAt_idx";
DROP INDEX IF EXISTS public."RepairRequest_clientId_idx";
DROP INDEX IF EXISTS public."RepairRequestSequence_orgId_year_key";
DROP INDEX IF EXISTS public."RepairMessage_orgId_jobId_idx";
DROP INDEX IF EXISTS public."RepairMessage_jobId_createdAt_idx";
DROP INDEX IF EXISTS public."ReorderRule_partId_locationId_key";
DROP INDEX IF EXISTS public."ReorderRule_orgId_isActive_idx";
DROP INDEX IF EXISTS public."Refund_saleId_idx";
DROP INDEX IF EXISTS public."Refund_orgId_refundedAt_idx";
DROP INDEX IF EXISTS public."Refund_invoiceId_idx";
DROP INDEX IF EXISTS public."Refund_creditNoteId_idx";
DROP INDEX IF EXISTS public."RecurringInvoice_orgId_isActive_nextDueAt_idx";
DROP INDEX IF EXISTS public."RecurringInvoice_clientId_idx";
DROP INDEX IF EXISTS public."RecurringInvoiceItem_recurringInvoiceId_idx";
DROP INDEX IF EXISTS public."RecurringExpense_supplierId_idx";
DROP INDEX IF EXISTS public."RecurringExpense_orgId_isActive_nextDueAt_idx";
DROP INDEX IF EXISTS public."Receipt_saleId_idx";
DROP INDEX IF EXISTS public."Receipt_receiptNumber_key";
DROP INDEX IF EXISTS public."Receipt_paymentId_idx";
DROP INDEX IF EXISTS public."Receipt_orgId_paymentId_key";
DROP INDEX IF EXISTS public."Receipt_orgId_issuedAt_idx";
DROP INDEX IF EXISTS public."Receipt_invoiceId_idx";
DROP INDEX IF EXISTS public."Receipt_clientId_idx";
DROP INDEX IF EXISTS public."RateLimit_resetAt_idx";
DROP INDEX IF EXISTS public."Quotation_quoteNumber_key";
DROP INDEX IF EXISTS public."Quotation_orgId_status_idx";
DROP INDEX IF EXISTS public."Quotation_orgId_createdAt_idx";
DROP INDEX IF EXISTS public."Quotation_leadId_idx";
DROP INDEX IF EXISTS public."Quotation_jobId_idx";
DROP INDEX IF EXISTS public."Quotation_convertedToInvoiceId_key";
DROP INDEX IF EXISTS public."Quotation_clientId_idx";
DROP INDEX IF EXISTS public."QuotationItem_quotationId_idx";
DROP INDEX IF EXISTS public."QuotationItem_partId_idx";
DROP INDEX IF EXISTS public."QualityCheck_orgId_jobId_status_idx";
DROP INDEX IF EXISTS public."PurchaseRequest_supplierId_idx";
DROP INDEX IF EXISTS public."PurchaseRequest_requestedById_idx";
DROP INDEX IF EXISTS public."PurchaseRequest_requestNumber_key";
DROP INDEX IF EXISTS public."PurchaseRequest_orgId_status_createdAt_idx";
DROP INDEX IF EXISTS public."PurchaseRequestItem_requestId_idx";
DROP INDEX IF EXISTS public."PurchaseRequestItem_partId_idx";
DROP INDEX IF EXISTS public."PurchaseOrder_supplierId_idx";
DROP INDEX IF EXISTS public."PurchaseOrder_orgId_idx";
DROP INDEX IF EXISTS public."PurchaseOrderItem_poId_idx";
DROP INDEX IF EXISTS public."PosSession_orgId_status_idx";
DROP INDEX IF EXISTS public."PosSession_operatorId_openedAt_idx";
DROP INDEX IF EXISTS public."PosSession_branchId_idx";
DROP INDEX IF EXISTS public."PortalUser_orgId_idx";
DROP INDEX IF EXISTS public."PortalUser_orgId_email_key";
DROP INDEX IF EXISTS public."PortalUser_clientId_idx";
DROP INDEX IF EXISTS public."PortalUserClient_portalUserId_idx";
DROP INDEX IF EXISTS public."PortalUserClient_portalUserId_clientId_key";
DROP INDEX IF EXISTS public."PortalUserClient_orgId_idx";
DROP INDEX IF EXISTS public."PortalUserClient_clientId_idx";
DROP INDEX IF EXISTS public."PortalSession_token_key";
DROP INDEX IF EXISTS public."PortalSession_portalUserId_idx";
DROP INDEX IF EXISTS public."Photo_orgId_idx";
DROP INDEX IF EXISTS public."Photo_jobId_visibility_idx";
DROP INDEX IF EXISTS public."Photo_jobId_uploadedAt_idx";
DROP INDEX IF EXISTS public."Payment_saleId_idx";
DROP INDEX IF EXISTS public."Payment_orgId_receivedAt_idx";
DROP INDEX IF EXISTS public."Payment_orgId_kind_receivedAt_idx";
DROP INDEX IF EXISTS public."Payment_invoiceId_idx";
DROP INDEX IF EXISTS public."PaymentReminderSettings_orgId_key";
DROP INDEX IF EXISTS public."PaymentAllocation_targetType_targetId_idx";
DROP INDEX IF EXISTS public."PaymentAllocation_orgId_paymentId_idx";
DROP INDEX IF EXISTS public."Part_sku_orgId_key";
DROP INDEX IF EXISTS public."Part_orgId_isActive_idx";
DROP INDEX IF EXISTS public."PartStockTransaction_saleId_idx";
DROP INDEX IF EXISTS public."PartStockTransaction_partId_createdAt_idx";
DROP INDEX IF EXISTS public."PartStockTransaction_orgId_createdAt_idx";
DROP INDEX IF EXISTS public."PartStockTransaction_jobId_idx";
DROP INDEX IF EXISTS public."PartReservation_partId_status_idx";
DROP INDEX IF EXISTS public."PartReservation_jobId_status_idx";
DROP INDEX IF EXISTS public."PartLocationStock_partId_locationId_key";
DROP INDEX IF EXISTS public."PartLocationStock_partId_idx";
DROP INDEX IF EXISTS public."PartLocationStock_orgId_locationId_idx";
DROP INDEX IF EXISTS public."OutboundMessage_templateKey_idx";
DROP INDEX IF EXISTS public."OutboundMessage_repairRequestId_idx";
DROP INDEX IF EXISTS public."OutboundMessage_providerMessageId_idx";
DROP INDEX IF EXISTS public."OutboundMessage_orgId_channel_status_nextAttemptAt_idx";
DROP INDEX IF EXISTS public."OutboundMessage_jobId_idx";
DROP INDEX IF EXISTS public."OutboundMessage_invoiceId_reminderStage_idx";
DROP INDEX IF EXISTS public."OutboundMessage_clientId_reminderStage_idx";
DROP INDEX IF EXISTS public."OutboundMessage_channel_status_nextAttemptAt_idx";
DROP INDEX IF EXISTS public."Organization_slug_key";
DROP INDEX IF EXISTS public."Organization_slug_idx";
DROP INDEX IF EXISTS public."Organization_isActive_idx";
DROP INDEX IF EXISTS public."OrgWhatsAppConfig_phoneNumberId_idx";
DROP INDEX IF EXISTS public."OrgUsageSnapshot_orgId_periodKey_metric_key";
DROP INDEX IF EXISTS public."OrgUsageSnapshot_orgId_metric_capturedAt_idx";
DROP INDEX IF EXISTS public."OrgSubscriptionEvent_provider_providerEventId_idx";
DROP INDEX IF EXISTS public."OrgSubscriptionEvent_orgId_occurredAt_idx";
DROP INDEX IF EXISTS public."OrgModuleGrant_orgId_idx";
DROP INDEX IF EXISTS public."OrgFeatureEntitlement_orgId_feature_key";
DROP INDEX IF EXISTS public."OrgFeatureEntitlement_orgId_enabled_idx";
DROP INDEX IF EXISTS public."OneTimeExternalTechAssignment_jobId_key";
DROP INDEX IF EXISTS public."OneTimeExternalTechAssignment_assignedAt_idx";
DROP INDEX IF EXISTS public."Notification_userId_isRead_idx";
DROP INDEX IF EXISTS public."Notification_orgId_isRead_createdAt_idx";
DROP INDEX IF EXISTS public."Notification_jobId_idx";
DROP INDEX IF EXISTS public."NotificationPreferences_userId_key";
DROP INDEX IF EXISTS public."Lead_orgId_updatedAt_idx";
DROP INDEX IF EXISTS public."Lead_orgId_status_idx";
DROP INDEX IF EXISTS public."Lead_createdAt_idx";
DROP INDEX IF EXISTS public."Lead_assignedToId_idx";
DROP INDEX IF EXISTS public."LeadActivity_userId_createdAt_idx";
DROP INDEX IF EXISTS public."LeadActivity_leadId_createdAt_idx";
DROP INDEX IF EXISTS public."JournalLine_journalEntryId_idx";
DROP INDEX IF EXISTS public."JournalLine_accountId_idx";
DROP INDEX IF EXISTS public."JournalEntry_orgId_status_idx";
DROP INDEX IF EXISTS public."JournalEntry_orgId_status_date_idx";
DROP INDEX IF EXISTS public."JournalEntry_orgId_reference_idx";
DROP INDEX IF EXISTS public."JournalEntry_orgId_entryNumber_key";
DROP INDEX IF EXISTS public."JournalEntry_orgId_date_idx";
DROP INDEX IF EXISTS public."Job_status_updatedAt_idx";
DROP INDEX IF EXISTS public."Job_status_receivedAt_idx";
DROP INDEX IF EXISTS public."Job_repairPath_idx";
DROP INDEX IF EXISTS public."Job_quotationNumber_key";
DROP INDEX IF EXISTS public."Job_orgId_status_idx";
DROP INDEX IF EXISTS public."Job_orgId_repairPath_status_idx";
DROP INDEX IF EXISTS public."Job_orgId_receivedAt_idx";
DROP INDEX IF EXISTS public."Job_orgId_jobNumber_idx";
DROP INDEX IF EXISTS public."Job_orgId_idx";
DROP INDEX IF EXISTS public."Job_orgId_completedAt_idx";
DROP INDEX IF EXISTS public."Job_jobNumber_key";
DROP INDEX IF EXISTS public."Job_invoiceNumber_key";
DROP INDEX IF EXISTS public."Job_deviceId_idx";
DROP INDEX IF EXISTS public."Job_createdById_idx";
DROP INDEX IF EXISTS public."Job_completedAt_idx";
DROP INDEX IF EXISTS public."Job_clientId_idx";
DROP INDEX IF EXISTS public."Job_assignedToId_status_idx";
DROP INDEX IF EXISTS public."JobStatusHistory_orgId_toStatus_changedAt_idx";
DROP INDEX IF EXISTS public."JobStatusHistory_orgId_jobId_changedAt_idx";
DROP INDEX IF EXISTS public."JobAssignmentHistory_orgId_jobId_startedAt_idx";
DROP INDEX IF EXISTS public."JobAssignmentHistory_assignedToId_startedAt_idx";
DROP INDEX IF EXISTS public."Invoice_orgId_status_idx";
DROP INDEX IF EXISTS public."Invoice_orgId_issuedAt_idx";
DROP INDEX IF EXISTS public."Invoice_orgId_invoiceType_idx";
DROP INDEX IF EXISTS public."Invoice_orgId_createdAt_idx";
DROP INDEX IF EXISTS public."Invoice_jobId_key";
DROP INDEX IF EXISTS public."Invoice_invoiceNumber_key";
DROP INDEX IF EXISTS public."Invoice_clientId_idx";
DROP INDEX IF EXISTS public."InvoiceLine_sourceType_sourceId_idx";
DROP INDEX IF EXISTS public."InvoiceLine_orgId_invoiceId_idx";
DROP INDEX IF EXISTS public."InvoiceAttachment_orgId_idx";
DROP INDEX IF EXISTS public."InvoiceAttachment_invoiceId_idx";
DROP INDEX IF EXISTS public."InventoryCategory_orgId_name_key";
DROP INDEX IF EXISTS public."InventoryCategory_orgId_isActive_idx";
DROP INDEX IF EXISTS public."InboundMessage_wamid_key";
DROP INDEX IF EXISTS public."InboundMessage_orgId_isRead_createdAt_idx";
DROP INDEX IF EXISTS public."InboundMessage_jobId_timestamp_idx";
DROP INDEX IF EXISTS public."InboundMessage_isRead_createdAt_idx";
DROP INDEX IF EXISTS public."InboundMessage_from_timestamp_idx";
DROP INDEX IF EXISTS public."InboundMessage_clientId_isRead_idx";
DROP INDEX IF EXISTS public."GoodsReceived_supplierId_idx";
DROP INDEX IF EXISTS public."GoodsReceived_poId_idx";
DROP INDEX IF EXISTS public."GoodsReceived_orgId_receivedAt_idx";
DROP INDEX IF EXISTS public."GoodsReceived_locationId_idx";
DROP INDEX IF EXISTS public."GoodsReceived_grnNumber_key";
DROP INDEX IF EXISTS public."GoodsReceivedItem_poItemId_idx";
DROP INDEX IF EXISTS public."GoodsReceivedItem_partId_idx";
DROP INDEX IF EXISTS public."GoodsReceivedItem_grnId_idx";
DROP INDEX IF EXISTS public."FxReferenceRate_fetchedAt_idx";
DROP INDEX IF EXISTS public."FxReferenceRate_base_quote_key";
DROP INDEX IF EXISTS public."FileAsset_storageKey_idx";
DROP INDEX IF EXISTS public."FileAsset_orgId_ownerType_ownerId_idx";
DROP INDEX IF EXISTS public."FieldVisit_orgId_status_idx";
DROP INDEX IF EXISTS public."FieldVisit_jobId_idx";
DROP INDEX IF EXISTS public."FieldVisit_branchId_idx";
DROP INDEX IF EXISTS public."FieldVisit_assignedToId_scheduledAt_idx";
DROP INDEX IF EXISTS public."Expense_supplierId_idx";
DROP INDEX IF EXISTS public."Expense_orgId_paidAt_idx";
DROP INDEX IF EXISTS public."Expense_orgId_dueAt_idx";
DROP INDEX IF EXISTS public."Expense_orgId_createdAt_idx";
DROP INDEX IF EXISTS public."Expense_orgId_category_idx";
DROP INDEX IF EXISTS public."Expense_expenseNumber_key";
DROP INDEX IF EXISTS public."ExpensePayment_orgId_paidAt_idx";
DROP INDEX IF EXISTS public."ExpensePayment_expenseId_idx";
DROP INDEX IF EXISTS public."DocumentTaxLine_orgId_documentType_documentId_idx";
DROP INDEX IF EXISTS public."DocumentSequence_orgId_type_year_month_key";
DROP INDEX IF EXISTS public."DocumentBrandingSettings_orgId_key";
DROP INDEX IF EXISTS public."DiagnosisReport_orgId_jobId_createdAt_idx";
DROP INDEX IF EXISTS public."Device_serialOrImei_idx";
DROP INDEX IF EXISTS public."Device_orgId_idx";
DROP INDEX IF EXISTS public."Device_clientId_idx";
DROP INDEX IF EXISTS public."DeviceSpecification_orgId_key_idx";
DROP INDEX IF EXISTS public."DeviceSpecification_deviceId_key_key";
DROP INDEX IF EXISTS public."Department_orgId_code_key";
DROP INDEX IF EXISTS public."DeliveryNote_saleId_idx";
DROP INDEX IF EXISTS public."DeliveryNote_orgId_deliveredAt_idx";
DROP INDEX IF EXISTS public."DeliveryNote_invoiceId_idx";
DROP INDEX IF EXISTS public."DeliveryNote_deliveryNoteNumber_key";
DROP INDEX IF EXISTS public."DeliveryNoteItem_saleItemId_idx";
DROP INDEX IF EXISTS public."DeliveryNoteItem_partId_idx";
DROP INDEX IF EXISTS public."DeliveryNoteItem_deliveryNoteId_idx";
DROP INDEX IF EXISTS public."CustomerConsent_orgId_clientId_consentType_idx";
DROP INDEX IF EXISTS public."CustomerConsent_orgId_capturedAt_idx";
DROP INDEX IF EXISTS public."CustomerApproval_orgId_requestedAt_idx";
DROP INDEX IF EXISTS public."CustomerApproval_orgId_jobId_status_idx";
DROP INDEX IF EXISTS public."CreditNote_saleId_idx";
DROP INDEX IF EXISTS public."CreditNote_orgId_issuedAt_idx";
DROP INDEX IF EXISTS public."CreditNote_invoiceId_idx";
DROP INDEX IF EXISTS public."CreditNote_creditNoteNumber_key";
DROP INDEX IF EXISTS public."CreditNoteItem_partId_idx";
DROP INDEX IF EXISTS public."CreditNoteItem_creditNoteId_idx";
DROP INDEX IF EXISTS public."Conversation_orgId_status_lastMessageAt_idx";
DROP INDEX IF EXISTS public."Conversation_jobId_idx";
DROP INDEX IF EXISTS public."Conversation_clientId_idx";
DROP INDEX IF EXISTS public."ConversationMessage_providerMessageId_idx";
DROP INDEX IF EXISTS public."ConversationMessage_orgId_conversationId_createdAt_idx";
DROP INDEX IF EXISTS public."Complaint_orgId_status_createdAt_idx";
DROP INDEX IF EXISTS public."Complaint_orgId_createdAt_idx";
DROP INDEX IF EXISTS public."Complaint_jobId_idx";
DROP INDEX IF EXISTS public."Complaint_complaintNumber_key";
DROP INDEX IF EXISTS public."CommunicationTemplate_orgId_channel_isActive_idx";
DROP INDEX IF EXISTS public."CommunicationTemplate_key_channel_orgId_key";
DROP INDEX IF EXISTS public."CommunicationTemplateVersion_templateId_version_key";
DROP INDEX IF EXISTS public."CommunicationTemplateVersion_orgId_status_idx";
DROP INDEX IF EXISTS public."CommunicationPolicy_status_orgId_key";
DROP INDEX IF EXISTS public."CommunicationPolicy_orgId_templateKey_idx";
DROP INDEX IF EXISTS public."Client_phone_orgId_key";
DROP INDEX IF EXISTS public."Client_orgId_updatedAt_idx";
DROP INDEX IF EXISTS public."Client_orgId_idx";
DROP INDEX IF EXISTS public."ClientMergeRecord_targetClientId_idx";
DROP INDEX IF EXISTS public."ClientMergeRecord_sourceClientId_idx";
DROP INDEX IF EXISTS public."ClientMergeRecord_orgId_mergedAt_idx";
DROP INDEX IF EXISTS public."ChartOfAccount_orgId_type_idx";
DROP INDEX IF EXISTS public."ChartOfAccount_orgId_code_key";
DROP INDEX IF EXISTS public."CashierShift_orgId_branchId_status_idx";
DROP INDEX IF EXISTS public."CashierShift_cashierId_openedAt_idx";
DROP INDEX IF EXISTS public."Campaign_orgId_status_idx";
DROP INDEX IF EXISTS public."CampaignContact_orgId_idx";
DROP INDEX IF EXISTS public."CampaignContact_campaignId_status_idx";
DROP INDEX IF EXISTS public."CampaignContact_campaignId_leadId_key";
DROP INDEX IF EXISTS public."CampaignContact_campaignId_clientId_key";
DROP INDEX IF EXISTS public."Branch_orgId_idx";
DROP INDEX IF EXISTS public."BillingEvent_status_event_idx";
DROP INDEX IF EXISTS public."BillingEvent_orgId_createdAt_idx";
DROP INDEX IF EXISTS public."BankTransaction_orgId_date_idx";
DROP INDEX IF EXISTS public."BankTransaction_bankAccountId_date_idx";
DROP INDEX IF EXISTS public."BankAccount_orgId_ledgerCode_idx";
DROP INDEX IF EXISTS public."BankAccount_orgId_idx";
DROP INDEX IF EXISTS public."AuditLog_userId_createdAt_idx";
DROP INDEX IF EXISTS public."AuditLog_orgId_createdAt_idx";
DROP INDEX IF EXISTS public."AuditLog_jobId_createdAt_idx";
DROP INDEX IF EXISTS public."AiPromptLog_promptVersion_createdAt_idx";
DROP INDEX IF EXISTS public."AiPromptLog_orgId_feature_createdAt_idx";
DROP INDEX IF EXISTS public."AiKnowledgeArticle_orgId_module_isActive_idx";
DROP INDEX IF EXISTS public."AiKnowledgeArticle_isActive_updatedAt_idx";
DROP INDEX IF EXISTS public."AiFeedback_rating_createdAt_idx";
DROP INDEX IF EXISTS public."AiFeedback_orgId_feature_createdAt_idx";
ALTER TABLE IF EXISTS ONLY public._prisma_migrations DROP CONSTRAINT IF EXISTS _prisma_migrations_pkey;
ALTER TABLE IF EXISTS ONLY public."WarrantyClaim" DROP CONSTRAINT IF EXISTS "WarrantyClaim_pkey";
ALTER TABLE IF EXISTS ONLY public."Verification" DROP CONSTRAINT IF EXISTS "Verification_pkey";
ALTER TABLE IF EXISTS ONLY public."User" DROP CONSTRAINT IF EXISTS "User_pkey";
ALTER TABLE IF EXISTS ONLY public."UserPermission" DROP CONSTRAINT IF EXISTS "UserPermission_pkey";
ALTER TABLE IF EXISTS ONLY public."UserInvite" DROP CONSTRAINT IF EXISTS "UserInvite_pkey";
ALTER TABLE IF EXISTS ONLY public."UserGroup" DROP CONSTRAINT IF EXISTS "UserGroup_pkey";
ALTER TABLE IF EXISTS ONLY public."UserGroupPermission" DROP CONSTRAINT IF EXISTS "UserGroupPermission_pkey";
ALTER TABLE IF EXISTS ONLY public."UserGroupMember" DROP CONSTRAINT IF EXISTS "UserGroupMember_pkey";
ALTER TABLE IF EXISTS ONLY public."UserAccessAudit" DROP CONSTRAINT IF EXISTS "UserAccessAudit_pkey";
ALTER TABLE IF EXISTS ONLY public."TechnicianPayout" DROP CONSTRAINT IF EXISTS "TechnicianPayout_pkey";
ALTER TABLE IF EXISTS ONLY public."TaxRate" DROP CONSTRAINT IF EXISTS "TaxRate_pkey";
ALTER TABLE IF EXISTS ONLY public."SystemAuditEvent" DROP CONSTRAINT IF EXISTS "SystemAuditEvent_pkey";
ALTER TABLE IF EXISTS ONLY public."SystemAnnouncement" DROP CONSTRAINT IF EXISTS "SystemAnnouncement_pkey";
ALTER TABLE IF EXISTS ONLY public."Supplier" DROP CONSTRAINT IF EXISTS "Supplier_pkey";
ALTER TABLE IF EXISTS ONLY public."SupplierPrice" DROP CONSTRAINT IF EXISTS "SupplierPrice_pkey";
ALTER TABLE IF EXISTS ONLY public."SupplierPayment" DROP CONSTRAINT IF EXISTS "SupplierPayment_pkey";
ALTER TABLE IF EXISTS ONLY public."SupplierBill" DROP CONSTRAINT IF EXISTS "SupplierBill_pkey";
ALTER TABLE IF EXISTS ONLY public."SupplierBillItem" DROP CONSTRAINT IF EXISTS "SupplierBillItem_pkey";
ALTER TABLE IF EXISTS ONLY public."StockTransfer" DROP CONSTRAINT IF EXISTS "StockTransfer_pkey";
ALTER TABLE IF EXISTS ONLY public."StockTransferItem" DROP CONSTRAINT IF EXISTS "StockTransferItem_pkey";
ALTER TABLE IF EXISTS ONLY public."StockLocation" DROP CONSTRAINT IF EXISTS "StockLocation_pkey";
ALTER TABLE IF EXISTS ONLY public."StockCount" DROP CONSTRAINT IF EXISTS "StockCount_pkey";
ALTER TABLE IF EXISTS ONLY public."StockCountItem" DROP CONSTRAINT IF EXISTS "StockCountItem_pkey";
ALTER TABLE IF EXISTS ONLY public."SmsUsage" DROP CONSTRAINT IF EXISTS "SmsUsage_pkey";
ALTER TABLE IF EXISTS ONLY public."Session" DROP CONSTRAINT IF EXISTS "Session_pkey";
ALTER TABLE IF EXISTS ONLY public."SalesTarget" DROP CONSTRAINT IF EXISTS "SalesTarget_pkey";
ALTER TABLE IF EXISTS ONLY public."Sale" DROP CONSTRAINT IF EXISTS "Sale_pkey";
ALTER TABLE IF EXISTS ONLY public."SaleItem" DROP CONSTRAINT IF EXISTS "SaleItem_pkey";
ALTER TABLE IF EXISTS ONLY public."RepairTask" DROP CONSTRAINT IF EXISTS "RepairTask_pkey";
ALTER TABLE IF EXISTS ONLY public."RepairRequest" DROP CONSTRAINT IF EXISTS "RepairRequest_pkey";
ALTER TABLE IF EXISTS ONLY public."RepairRequestSequence" DROP CONSTRAINT IF EXISTS "RepairRequestSequence_pkey";
ALTER TABLE IF EXISTS ONLY public."RepairMessage" DROP CONSTRAINT IF EXISTS "RepairMessage_pkey";
ALTER TABLE IF EXISTS ONLY public."ReorderRule" DROP CONSTRAINT IF EXISTS "ReorderRule_pkey";
ALTER TABLE IF EXISTS ONLY public."Refund" DROP CONSTRAINT IF EXISTS "Refund_pkey";
ALTER TABLE IF EXISTS ONLY public."RecurringInvoice" DROP CONSTRAINT IF EXISTS "RecurringInvoice_pkey";
ALTER TABLE IF EXISTS ONLY public."RecurringInvoiceItem" DROP CONSTRAINT IF EXISTS "RecurringInvoiceItem_pkey";
ALTER TABLE IF EXISTS ONLY public."RecurringExpense" DROP CONSTRAINT IF EXISTS "RecurringExpense_pkey";
ALTER TABLE IF EXISTS ONLY public."Receipt" DROP CONSTRAINT IF EXISTS "Receipt_pkey";
ALTER TABLE IF EXISTS ONLY public."RateLimit" DROP CONSTRAINT IF EXISTS "RateLimit_pkey";
ALTER TABLE IF EXISTS ONLY public."Quotation" DROP CONSTRAINT IF EXISTS "Quotation_pkey";
ALTER TABLE IF EXISTS ONLY public."QuotationItem" DROP CONSTRAINT IF EXISTS "QuotationItem_pkey";
ALTER TABLE IF EXISTS ONLY public."QualityCheck" DROP CONSTRAINT IF EXISTS "QualityCheck_pkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseRequest" DROP CONSTRAINT IF EXISTS "PurchaseRequest_pkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseRequestItem" DROP CONSTRAINT IF EXISTS "PurchaseRequestItem_pkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseOrder" DROP CONSTRAINT IF EXISTS "PurchaseOrder_pkey";
ALTER TABLE IF EXISTS ONLY public."PurchaseOrderItem" DROP CONSTRAINT IF EXISTS "PurchaseOrderItem_pkey";
ALTER TABLE IF EXISTS ONLY public."PosSession" DROP CONSTRAINT IF EXISTS "PosSession_pkey";
ALTER TABLE IF EXISTS ONLY public."PortalUser" DROP CONSTRAINT IF EXISTS "PortalUser_pkey";
ALTER TABLE IF EXISTS ONLY public."PortalUserClient" DROP CONSTRAINT IF EXISTS "PortalUserClient_pkey";
ALTER TABLE IF EXISTS ONLY public."PortalSession" DROP CONSTRAINT IF EXISTS "PortalSession_pkey";
ALTER TABLE IF EXISTS ONLY public."PlatformSetting" DROP CONSTRAINT IF EXISTS "PlatformSetting_pkey";
ALTER TABLE IF EXISTS ONLY public."Photo" DROP CONSTRAINT IF EXISTS "Photo_pkey";
ALTER TABLE IF EXISTS ONLY public."Payment" DROP CONSTRAINT IF EXISTS "Payment_pkey";
ALTER TABLE IF EXISTS ONLY public."PaymentReminderSettings" DROP CONSTRAINT IF EXISTS "PaymentReminderSettings_pkey";
ALTER TABLE IF EXISTS ONLY public."PaymentAllocation" DROP CONSTRAINT IF EXISTS "PaymentAllocation_pkey";
ALTER TABLE IF EXISTS ONLY public."Part" DROP CONSTRAINT IF EXISTS "Part_pkey";
ALTER TABLE IF EXISTS ONLY public."PartStockTransaction" DROP CONSTRAINT IF EXISTS "PartStockTransaction_pkey";
ALTER TABLE IF EXISTS ONLY public."PartReservation" DROP CONSTRAINT IF EXISTS "PartReservation_pkey";
ALTER TABLE IF EXISTS ONLY public."PartLocationStock" DROP CONSTRAINT IF EXISTS "PartLocationStock_pkey";
ALTER TABLE IF EXISTS ONLY public."OutboundMessage" DROP CONSTRAINT IF EXISTS "OutboundMessage_pkey";
ALTER TABLE IF EXISTS ONLY public."Organization" DROP CONSTRAINT IF EXISTS "Organization_pkey";
ALTER TABLE IF EXISTS ONLY public."OrgWhatsAppConfig" DROP CONSTRAINT IF EXISTS "OrgWhatsAppConfig_pkey";
ALTER TABLE IF EXISTS ONLY public."OrgUsageSnapshot" DROP CONSTRAINT IF EXISTS "OrgUsageSnapshot_pkey";
ALTER TABLE IF EXISTS ONLY public."OrgSubscriptionEvent" DROP CONSTRAINT IF EXISTS "OrgSubscriptionEvent_pkey";
ALTER TABLE IF EXISTS ONLY public."OrgModuleGrant" DROP CONSTRAINT IF EXISTS "OrgModuleGrant_pkey";
ALTER TABLE IF EXISTS ONLY public."OrgFeatureEntitlement" DROP CONSTRAINT IF EXISTS "OrgFeatureEntitlement_pkey";
ALTER TABLE IF EXISTS ONLY public."OneTimeExternalTechAssignment" DROP CONSTRAINT IF EXISTS "OneTimeExternalTechAssignment_pkey";
ALTER TABLE IF EXISTS ONLY public."Notification" DROP CONSTRAINT IF EXISTS "Notification_pkey";
ALTER TABLE IF EXISTS ONLY public."NotificationPreferences" DROP CONSTRAINT IF EXISTS "NotificationPreferences_pkey";
ALTER TABLE IF EXISTS ONLY public."Lead" DROP CONSTRAINT IF EXISTS "Lead_pkey";
ALTER TABLE IF EXISTS ONLY public."LeadActivity" DROP CONSTRAINT IF EXISTS "LeadActivity_pkey";
ALTER TABLE IF EXISTS ONLY public."JournalLine" DROP CONSTRAINT IF EXISTS "JournalLine_pkey";
ALTER TABLE IF EXISTS ONLY public."JournalEntry" DROP CONSTRAINT IF EXISTS "JournalEntry_pkey";
ALTER TABLE IF EXISTS ONLY public."Job" DROP CONSTRAINT IF EXISTS "Job_pkey";
ALTER TABLE IF EXISTS ONLY public."JobStatusHistory" DROP CONSTRAINT IF EXISTS "JobStatusHistory_pkey";
ALTER TABLE IF EXISTS ONLY public."JobAssignmentHistory" DROP CONSTRAINT IF EXISTS "JobAssignmentHistory_pkey";
ALTER TABLE IF EXISTS ONLY public."Invoice" DROP CONSTRAINT IF EXISTS "Invoice_pkey";
ALTER TABLE IF EXISTS ONLY public."InvoiceLine" DROP CONSTRAINT IF EXISTS "InvoiceLine_pkey";
ALTER TABLE IF EXISTS ONLY public."InvoiceAttachment" DROP CONSTRAINT IF EXISTS "InvoiceAttachment_pkey";
ALTER TABLE IF EXISTS ONLY public."InventoryCategory" DROP CONSTRAINT IF EXISTS "InventoryCategory_pkey";
ALTER TABLE IF EXISTS ONLY public."InboundMessage" DROP CONSTRAINT IF EXISTS "InboundMessage_pkey";
ALTER TABLE IF EXISTS ONLY public."GoodsReceived" DROP CONSTRAINT IF EXISTS "GoodsReceived_pkey";
ALTER TABLE IF EXISTS ONLY public."GoodsReceivedItem" DROP CONSTRAINT IF EXISTS "GoodsReceivedItem_pkey";
ALTER TABLE IF EXISTS ONLY public."FxReferenceRate" DROP CONSTRAINT IF EXISTS "FxReferenceRate_pkey";
ALTER TABLE IF EXISTS ONLY public."FileAsset" DROP CONSTRAINT IF EXISTS "FileAsset_pkey";
ALTER TABLE IF EXISTS ONLY public."FieldVisit" DROP CONSTRAINT IF EXISTS "FieldVisit_pkey";
ALTER TABLE IF EXISTS ONLY public."Expense" DROP CONSTRAINT IF EXISTS "Expense_pkey";
ALTER TABLE IF EXISTS ONLY public."ExpensePayment" DROP CONSTRAINT IF EXISTS "ExpensePayment_pkey";
ALTER TABLE IF EXISTS ONLY public."DocumentTaxLine" DROP CONSTRAINT IF EXISTS "DocumentTaxLine_pkey";
ALTER TABLE IF EXISTS ONLY public."DocumentSequence" DROP CONSTRAINT IF EXISTS "DocumentSequence_pkey";
ALTER TABLE IF EXISTS ONLY public."DocumentBrandingSettings" DROP CONSTRAINT IF EXISTS "DocumentBrandingSettings_pkey";
ALTER TABLE IF EXISTS ONLY public."DiagnosisReport" DROP CONSTRAINT IF EXISTS "DiagnosisReport_pkey";
ALTER TABLE IF EXISTS ONLY public."Device" DROP CONSTRAINT IF EXISTS "Device_pkey";
ALTER TABLE IF EXISTS ONLY public."DeviceSpecification" DROP CONSTRAINT IF EXISTS "DeviceSpecification_pkey";
ALTER TABLE IF EXISTS ONLY public."Department" DROP CONSTRAINT IF EXISTS "Department_pkey";
ALTER TABLE IF EXISTS ONLY public."DeliveryNote" DROP CONSTRAINT IF EXISTS "DeliveryNote_pkey";
ALTER TABLE IF EXISTS ONLY public."DeliveryNoteItem" DROP CONSTRAINT IF EXISTS "DeliveryNoteItem_pkey";
ALTER TABLE IF EXISTS ONLY public."CustomerConsent" DROP CONSTRAINT IF EXISTS "CustomerConsent_pkey";
ALTER TABLE IF EXISTS ONLY public."CustomerApproval" DROP CONSTRAINT IF EXISTS "CustomerApproval_pkey";
ALTER TABLE IF EXISTS ONLY public."CreditNote" DROP CONSTRAINT IF EXISTS "CreditNote_pkey";
ALTER TABLE IF EXISTS ONLY public."CreditNoteItem" DROP CONSTRAINT IF EXISTS "CreditNoteItem_pkey";
ALTER TABLE IF EXISTS ONLY public."Conversation" DROP CONSTRAINT IF EXISTS "Conversation_pkey";
ALTER TABLE IF EXISTS ONLY public."ConversationMessage" DROP CONSTRAINT IF EXISTS "ConversationMessage_pkey";
ALTER TABLE IF EXISTS ONLY public."Complaint" DROP CONSTRAINT IF EXISTS "Complaint_pkey";
ALTER TABLE IF EXISTS ONLY public."CommunicationTemplate" DROP CONSTRAINT IF EXISTS "CommunicationTemplate_pkey";
ALTER TABLE IF EXISTS ONLY public."CommunicationTemplateVersion" DROP CONSTRAINT IF EXISTS "CommunicationTemplateVersion_pkey";
ALTER TABLE IF EXISTS ONLY public."CommunicationPolicy" DROP CONSTRAINT IF EXISTS "CommunicationPolicy_pkey";
ALTER TABLE IF EXISTS ONLY public."Client" DROP CONSTRAINT IF EXISTS "Client_pkey";
ALTER TABLE IF EXISTS ONLY public."ClientNote" DROP CONSTRAINT IF EXISTS "ClientNote_pkey";
ALTER TABLE IF EXISTS ONLY public."ClientMergeRecord" DROP CONSTRAINT IF EXISTS "ClientMergeRecord_pkey";
ALTER TABLE IF EXISTS ONLY public."ChartOfAccount" DROP CONSTRAINT IF EXISTS "ChartOfAccount_pkey";
ALTER TABLE IF EXISTS ONLY public."CashierShift" DROP CONSTRAINT IF EXISTS "CashierShift_pkey";
ALTER TABLE IF EXISTS ONLY public."Campaign" DROP CONSTRAINT IF EXISTS "Campaign_pkey";
ALTER TABLE IF EXISTS ONLY public."CampaignContact" DROP CONSTRAINT IF EXISTS "CampaignContact_pkey";
ALTER TABLE IF EXISTS ONLY public."Branch" DROP CONSTRAINT IF EXISTS "Branch_pkey";
ALTER TABLE IF EXISTS ONLY public."BillingEvent" DROP CONSTRAINT IF EXISTS "BillingEvent_pkey";
ALTER TABLE IF EXISTS ONLY public."BankTransaction" DROP CONSTRAINT IF EXISTS "BankTransaction_pkey";
ALTER TABLE IF EXISTS ONLY public."BankAccount" DROP CONSTRAINT IF EXISTS "BankAccount_pkey";
ALTER TABLE IF EXISTS ONLY public."AuditLog" DROP CONSTRAINT IF EXISTS "AuditLog_pkey";
ALTER TABLE IF EXISTS ONLY public."AiPromptLog" DROP CONSTRAINT IF EXISTS "AiPromptLog_pkey";
ALTER TABLE IF EXISTS ONLY public."AiOrgSettings" DROP CONSTRAINT IF EXISTS "AiOrgSettings_pkey";
ALTER TABLE IF EXISTS ONLY public."AiKnowledgeArticle" DROP CONSTRAINT IF EXISTS "AiKnowledgeArticle_pkey";
ALTER TABLE IF EXISTS ONLY public."AiFeedback" DROP CONSTRAINT IF EXISTS "AiFeedback_pkey";
ALTER TABLE IF EXISTS ONLY public."Account" DROP CONSTRAINT IF EXISTS "Account_pkey";
DROP TABLE IF EXISTS public._prisma_migrations;
DROP TABLE IF EXISTS public."WarrantyClaim";
DROP TABLE IF EXISTS public."Verification";
DROP TABLE IF EXISTS public."UserPermission";
DROP TABLE IF EXISTS public."UserInvite";
DROP TABLE IF EXISTS public."UserGroupPermission";
DROP TABLE IF EXISTS public."UserGroupMember";
DROP TABLE IF EXISTS public."UserGroup";
DROP TABLE IF EXISTS public."UserAccessAudit";
DROP TABLE IF EXISTS public."User";
DROP TABLE IF EXISTS public."TechnicianPayout";
DROP TABLE IF EXISTS public."TaxRate";
DROP TABLE IF EXISTS public."SystemAuditEvent";
DROP TABLE IF EXISTS public."SystemAnnouncement";
DROP TABLE IF EXISTS public."SupplierPrice";
DROP TABLE IF EXISTS public."SupplierPayment";
DROP TABLE IF EXISTS public."SupplierBillItem";
DROP TABLE IF EXISTS public."SupplierBill";
DROP TABLE IF EXISTS public."Supplier";
DROP TABLE IF EXISTS public."StockTransferItem";
DROP TABLE IF EXISTS public."StockTransfer";
DROP TABLE IF EXISTS public."StockLocation";
DROP TABLE IF EXISTS public."StockCountItem";
DROP TABLE IF EXISTS public."StockCount";
DROP TABLE IF EXISTS public."SmsUsage";
DROP TABLE IF EXISTS public."Session";
DROP TABLE IF EXISTS public."SalesTarget";
DROP TABLE IF EXISTS public."SaleItem";
DROP TABLE IF EXISTS public."Sale";
DROP TABLE IF EXISTS public."RepairTask";
DROP TABLE IF EXISTS public."RepairRequestSequence";
DROP TABLE IF EXISTS public."RepairRequest";
DROP TABLE IF EXISTS public."RepairMessage";
DROP TABLE IF EXISTS public."ReorderRule";
DROP TABLE IF EXISTS public."Refund";
DROP TABLE IF EXISTS public."RecurringInvoiceItem";
DROP TABLE IF EXISTS public."RecurringInvoice";
DROP TABLE IF EXISTS public."RecurringExpense";
DROP TABLE IF EXISTS public."Receipt";
DROP TABLE IF EXISTS public."RateLimit";
DROP TABLE IF EXISTS public."QuotationItem";
DROP TABLE IF EXISTS public."Quotation";
DROP TABLE IF EXISTS public."QualityCheck";
DROP TABLE IF EXISTS public."PurchaseRequestItem";
DROP TABLE IF EXISTS public."PurchaseRequest";
DROP TABLE IF EXISTS public."PurchaseOrderItem";
DROP TABLE IF EXISTS public."PurchaseOrder";
DROP TABLE IF EXISTS public."PosSession";
DROP TABLE IF EXISTS public."PortalUserClient";
DROP TABLE IF EXISTS public."PortalUser";
DROP TABLE IF EXISTS public."PortalSession";
DROP TABLE IF EXISTS public."PlatformSetting";
DROP TABLE IF EXISTS public."Photo";
DROP TABLE IF EXISTS public."PaymentReminderSettings";
DROP TABLE IF EXISTS public."PaymentAllocation";
DROP TABLE IF EXISTS public."Payment";
DROP TABLE IF EXISTS public."PartStockTransaction";
DROP TABLE IF EXISTS public."PartReservation";
DROP TABLE IF EXISTS public."PartLocationStock";
DROP TABLE IF EXISTS public."Part";
DROP TABLE IF EXISTS public."OutboundMessage";
DROP TABLE IF EXISTS public."Organization";
DROP TABLE IF EXISTS public."OrgWhatsAppConfig";
DROP TABLE IF EXISTS public."OrgUsageSnapshot";
DROP TABLE IF EXISTS public."OrgSubscriptionEvent";
DROP TABLE IF EXISTS public."OrgModuleGrant";
DROP TABLE IF EXISTS public."OrgFeatureEntitlement";
DROP TABLE IF EXISTS public."OneTimeExternalTechAssignment";
DROP TABLE IF EXISTS public."NotificationPreferences";
DROP TABLE IF EXISTS public."Notification";
DROP TABLE IF EXISTS public."LeadActivity";
DROP TABLE IF EXISTS public."Lead";
DROP TABLE IF EXISTS public."JournalLine";
DROP TABLE IF EXISTS public."JournalEntry";
DROP TABLE IF EXISTS public."JobStatusHistory";
DROP TABLE IF EXISTS public."JobAssignmentHistory";
DROP TABLE IF EXISTS public."Job";
DROP TABLE IF EXISTS public."InvoiceLine";
DROP TABLE IF EXISTS public."InvoiceAttachment";
DROP TABLE IF EXISTS public."Invoice";
DROP TABLE IF EXISTS public."InventoryCategory";
DROP TABLE IF EXISTS public."InboundMessage";
DROP TABLE IF EXISTS public."GoodsReceivedItem";
DROP TABLE IF EXISTS public."GoodsReceived";
DROP TABLE IF EXISTS public."FxReferenceRate";
DROP TABLE IF EXISTS public."FileAsset";
DROP TABLE IF EXISTS public."FieldVisit";
DROP TABLE IF EXISTS public."ExpensePayment";
DROP TABLE IF EXISTS public."Expense";
DROP TABLE IF EXISTS public."DocumentTaxLine";
DROP TABLE IF EXISTS public."DocumentSequence";
DROP TABLE IF EXISTS public."DocumentBrandingSettings";
DROP TABLE IF EXISTS public."DiagnosisReport";
DROP TABLE IF EXISTS public."DeviceSpecification";
DROP TABLE IF EXISTS public."Device";
DROP TABLE IF EXISTS public."Department";
DROP TABLE IF EXISTS public."DeliveryNoteItem";
DROP TABLE IF EXISTS public."DeliveryNote";
DROP TABLE IF EXISTS public."CustomerConsent";
DROP TABLE IF EXISTS public."CustomerApproval";
DROP TABLE IF EXISTS public."CreditNoteItem";
DROP TABLE IF EXISTS public."CreditNote";
DROP TABLE IF EXISTS public."ConversationMessage";
DROP TABLE IF EXISTS public."Conversation";
DROP TABLE IF EXISTS public."Complaint";
DROP TABLE IF EXISTS public."CommunicationTemplateVersion";
DROP TABLE IF EXISTS public."CommunicationTemplate";
DROP TABLE IF EXISTS public."CommunicationPolicy";
DROP TABLE IF EXISTS public."ClientNote";
DROP TABLE IF EXISTS public."ClientMergeRecord";
DROP TABLE IF EXISTS public."Client";
DROP TABLE IF EXISTS public."ChartOfAccount";
DROP TABLE IF EXISTS public."CashierShift";
DROP TABLE IF EXISTS public."CampaignContact";
DROP TABLE IF EXISTS public."Campaign";
DROP TABLE IF EXISTS public."Branch";
DROP TABLE IF EXISTS public."BillingEvent";
DROP TABLE IF EXISTS public."BankTransaction";
DROP TABLE IF EXISTS public."BankAccount";
DROP TABLE IF EXISTS public."AuditLog";
DROP TABLE IF EXISTS public."AiPromptLog";
DROP TABLE IF EXISTS public."AiOrgSettings";
DROP TABLE IF EXISTS public."AiKnowledgeArticle";
DROP TABLE IF EXISTS public."AiFeedback";
DROP TABLE IF EXISTS public."Account";
DROP TYPE IF EXISTS public."WorkflowReason";
DROP TYPE IF EXISTS public."UserAccessMode";
DROP TYPE IF EXISTS public."TimelineConfidence";
DROP TYPE IF EXISTS public."TechType";
DROP TYPE IF EXISTS public."TargetPeriod";
DROP TYPE IF EXISTS public."TargetMetric";
DROP TYPE IF EXISTS public."TargetEntityType";
DROP TYPE IF EXISTS public."SupplierBillStatus";
DROP TYPE IF EXISTS public."StockTransferStatus";
DROP TYPE IF EXISTS public."StockTransactionType";
DROP TYPE IF EXISTS public."StockCountStatus";
DROP TYPE IF EXISTS public."SoftwareInstallerSource";
DROP TYPE IF EXISTS public."ServiceType";
DROP TYPE IF EXISTS public."SaleStatus";
DROP TYPE IF EXISTS public."SaleBillingMode";
DROP TYPE IF EXISTS public."Role";
DROP TYPE IF EXISTS public."RepairRequestStatus";
DROP TYPE IF EXISTS public."RepairPath";
DROP TYPE IF EXISTS public."RepairHandoverStatus";
DROP TYPE IF EXISTS public."RecommendationOption";
DROP TYPE IF EXISTS public."QuotationStatus";
DROP TYPE IF EXISTS public."PurchaseRequestStatus";
DROP TYPE IF EXISTS public."PurchaseRequestPriority";
DROP TYPE IF EXISTS public."PurchaseOrderStatus";
DROP TYPE IF EXISTS public."PosSessionStatus";
DROP TYPE IF EXISTS public."PortalRole";
DROP TYPE IF EXISTS public."PaymentMethod";
DROP TYPE IF EXISTS public."PartReservationStatus";
DROP TYPE IF EXISTS public."OutboundMessageType";
DROP TYPE IF EXISTS public."OutboundMessageStatus";
DROP TYPE IF EXISTS public."OutboundMessageChannel";
DROP TYPE IF EXISTS public."OrgPlan";
DROP TYPE IF EXISTS public."OrgModule";
DROP TYPE IF EXISTS public."OrgBillingStatus";
DROP TYPE IF EXISTS public."NotificationType";
DROP TYPE IF EXISTS public."NotificationChannel";
DROP TYPE IF EXISTS public."LeadStatus";
DROP TYPE IF EXISTS public."LeadSource";
DROP TYPE IF EXISTS public."JournalEntryStatus";
DROP TYPE IF EXISTS public."JobStatus";
DROP TYPE IF EXISTS public."InvoiceType";
DROP TYPE IF EXISTS public."InvoiceStatus";
DROP TYPE IF EXISTS public."HandoverMethod";
DROP TYPE IF EXISTS public."GoodsReceivedStatus";
DROP TYPE IF EXISTS public."FieldVisitType";
DROP TYPE IF EXISTS public."FieldVisitStatus";
DROP TYPE IF EXISTS public."ExpenseCategory";
DROP TYPE IF EXISTS public."DeviceType";
DROP TYPE IF EXISTS public."DeliveryMethod";
DROP TYPE IF EXISTS public."ContactMethod";
DROP TYPE IF EXISTS public."ComplaintStatus";
DROP TYPE IF EXISTS public."ComplaintChannel";
DROP TYPE IF EXISTS public."ComplaintCategory";
DROP TYPE IF EXISTS public."CommunicationStatus";
DROP TYPE IF EXISTS public."CampaignType";
DROP TYPE IF EXISTS public."CampaignStatus";
DROP TYPE IF EXISTS public."CampaignContactStatus";
DROP TYPE IF EXISTS public."BankTransactionType";
DROP TYPE IF EXISTS public."AccountType";
--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS '';


--
-- Name: AccountType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."AccountType" AS ENUM (
    'ASSET',
    'LIABILITY',
    'EQUITY',
    'REVENUE',
    'EXPENSE'
);


--
-- Name: BankTransactionType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."BankTransactionType" AS ENUM (
    'CREDIT',
    'DEBIT'
);


--
-- Name: CampaignContactStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."CampaignContactStatus" AS ENUM (
    'PENDING',
    'SENT',
    'OPENED',
    'RESPONDED',
    'OPTED_OUT'
);


--
-- Name: CampaignStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."CampaignStatus" AS ENUM (
    'DRAFT',
    'ACTIVE',
    'PAUSED',
    'COMPLETED',
    'CANCELLED'
);


--
-- Name: CampaignType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."CampaignType" AS ENUM (
    'EMAIL',
    'SMS',
    'CALL',
    'WHATSAPP'
);


--
-- Name: CommunicationStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."CommunicationStatus" AS ENUM (
    'NONE',
    'AWAITING_RESPONSE',
    'APPROVED',
    'DECLINED'
);


--
-- Name: ComplaintCategory; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ComplaintCategory" AS ENUM (
    'SERVICE_QUALITY',
    'REPAIR_DELAY',
    'BILLING',
    'STAFF_CONDUCT',
    'DAMAGE_CAUSED',
    'UNRESOLVED_FAULT',
    'OTHER'
);


--
-- Name: ComplaintChannel; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ComplaintChannel" AS ENUM (
    'WEB',
    'WALK_IN',
    'PHONE',
    'WHATSAPP',
    'EMAIL'
);


--
-- Name: ComplaintStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ComplaintStatus" AS ENUM (
    'RECEIVED',
    'ACKNOWLEDGED',
    'INVESTIGATING',
    'RESOLVED',
    'CLOSED'
);


--
-- Name: ContactMethod; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ContactMethod" AS ENUM (
    'WHATSAPP',
    'PHONE',
    'EMAIL',
    'SMS'
);


--
-- Name: DeliveryMethod; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."DeliveryMethod" AS ENUM (
    'PICKUP',
    'DELIVERY',
    'COURIER'
);


--
-- Name: DeviceType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."DeviceType" AS ENUM (
    'PHONE_ANDROID',
    'PHONE_IPHONE',
    'TABLET',
    'WINDOWS_PC',
    'MAC',
    'OTHER'
);


--
-- Name: ExpenseCategory; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ExpenseCategory" AS ENUM (
    'RENT',
    'UTILITIES',
    'SALARIES',
    'SUPPLIES',
    'MARKETING',
    'TRAVEL',
    'EQUIPMENT',
    'MAINTENANCE',
    'TAXES',
    'OTHER'
);


--
-- Name: FieldVisitStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."FieldVisitStatus" AS ENUM (
    'SCHEDULED',
    'EN_ROUTE',
    'ARRIVED',
    'COMPLETED',
    'CANCELLED',
    'FAILED'
);


--
-- Name: FieldVisitType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."FieldVisitType" AS ENUM (
    'COLLECTION',
    'DELIVERY',
    'ONSITE_REPAIR',
    'ASSESSMENT',
    'FOLLOWUP'
);


--
-- Name: GoodsReceivedStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."GoodsReceivedStatus" AS ENUM (
    'POSTED',
    'CANCELLED'
);


--
-- Name: HandoverMethod; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."HandoverMethod" AS ENUM (
    'SELF_DROPOFF',
    'SEND_WITH_DELIVERY_PERSON',
    'REQUEST_PICKUP'
);


--
-- Name: InvoiceStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."InvoiceStatus" AS ENUM (
    'DRAFT',
    'ISSUED',
    'PAID',
    'VOID'
);


--
-- Name: InvoiceType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."InvoiceType" AS ENUM (
    'REPAIR',
    'SERVICE',
    'MERCHANDISE',
    'CONTRACT',
    'OTHER'
);


--
-- Name: JobStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."JobStatus" AS ENUM (
    'RECEIVED',
    'DIAGNOSING',
    'REFERRED',
    'PENDING_EXTERNAL_ASSIGNMENT',
    'ASSIGNED_ONE_TIME_EXTERNAL',
    'IN_EXTERNAL_REPAIR',
    'WAITING_FOR_PARTS',
    'RETURNED_FROM_EXTERNAL',
    'AWAITING_APPROVAL',
    'IN_REPAIR',
    'READY_FOR_PICKUP',
    'DELIVERED',
    'COMPLETED',
    'CLOSED'
);


--
-- Name: JournalEntryStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."JournalEntryStatus" AS ENUM (
    'DRAFT',
    'POSTED',
    'VOID'
);


--
-- Name: LeadSource; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."LeadSource" AS ENUM (
    'WALK_IN',
    'REFERRAL',
    'PHONE',
    'SOCIAL_MEDIA',
    'WEBSITE',
    'OTHER'
);


--
-- Name: LeadStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."LeadStatus" AS ENUM (
    'NEW',
    'CONTACTED',
    'QUALIFIED',
    'PROPOSAL_SENT',
    'WON',
    'LOST',
    'STALE'
);


--
-- Name: NotificationChannel; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."NotificationChannel" AS ENUM (
    'DASHBOARD',
    'WHATSAPP',
    'EMAIL'
);


--
-- Name: NotificationType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."NotificationType" AS ENUM (
    'STATUS_CHANGE',
    'APPROVAL_NEEDED',
    'JOB_ASSIGNED',
    'ESTIMATE_SUBMITTED',
    'PAYMENT_RECEIVED',
    'PAYOUT_GENERATED',
    'TIMELINE_UPDATED',
    'DELAY_NOTE_ADDED',
    'STOCK_LOW',
    'STOCK_OUT',
    'JOB_CREATED',
    'REPAIR_REQUEST_RECEIVED',
    'QUOTATION_ACCEPTED',
    'QUOTATION_REJECTED',
    'LEAD_WON',
    'LEAD_LOST',
    'PURCHASE_REQUEST_SUBMITTED',
    'PURCHASE_REQUEST_APPROVED',
    'STOCK_RECEIVED',
    'STOCK_TRANSFER_UPDATED',
    'STOCK_COUNT_APPROVED',
    'FIELD_VISIT_COMPLETED',
    'CREDIT_NOTE_ISSUED',
    'REFUND_ISSUED',
    'BILLING',
    'PORTAL_MESSAGE',
    'PAYABLE_DUE'
);


--
-- Name: OrgBillingStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."OrgBillingStatus" AS ENUM (
    'TRIALING',
    'ACTIVE',
    'PAST_DUE',
    'CANCELLED'
);


--
-- Name: OrgModule; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."OrgModule" AS ENUM (
    'JOBS',
    'INVENTORY',
    'POS',
    'PURCHASE_ORDERS',
    'INVOICING',
    'COMPLAINTS',
    'REPORTS',
    'SALES',
    'FIELD',
    'TARGETS'
);


--
-- Name: OrgPlan; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."OrgPlan" AS ENUM (
    'STARTER',
    'STANDARD',
    'GROWTH',
    'PREMIUM',
    'ENTERPRISE'
);


--
-- Name: OutboundMessageChannel; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."OutboundMessageChannel" AS ENUM (
    'WHATSAPP',
    'EMAIL'
);


--
-- Name: OutboundMessageStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."OutboundMessageStatus" AS ENUM (
    'PENDING',
    'SENT',
    'FAILED',
    'DEAD',
    'PREVIEW'
);


--
-- Name: OutboundMessageType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."OutboundMessageType" AS ENUM (
    'REPAIR_REQUEST_CONFIRMATION',
    'FRONT_DESK_APPROVED',
    'FRONT_DESK_REJECTED',
    'INTAKE_APPROVED',
    'INTAKE_REJECTED',
    'JOB_CREATED',
    'JOB_COMPLETED',
    'JOB_STATUS_UPDATE',
    'READY_FOR_PICKUP_NUDGE_1',
    'READY_FOR_PICKUP_NUDGE_2',
    'REPAIR_REQUEST_EMAIL_ALERT',
    'ADMIN_TEST',
    'STAFF_REPLY',
    'INVOICE_REMINDER',
    'WARRANTY_CLAIM_UPDATE',
    'CAMPAIGN_MESSAGE'
);


--
-- Name: PartReservationStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."PartReservationStatus" AS ENUM (
    'RESERVED',
    'CONSUMED',
    'RELEASED'
);


--
-- Name: PaymentMethod; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."PaymentMethod" AS ENUM (
    'CASH',
    'MOBILE_MONEY',
    'BANK_TRANSFER',
    'CARD',
    'OTHER'
);


--
-- Name: PortalRole; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."PortalRole" AS ENUM (
    'ORG_ADMIN',
    'IT_OFFICER',
    'MEMBER'
);


--
-- Name: PosSessionStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."PosSessionStatus" AS ENUM (
    'OPEN',
    'CLOSED'
);


--
-- Name: PurchaseOrderStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."PurchaseOrderStatus" AS ENUM (
    'DRAFT',
    'ORDERED',
    'PARTIAL',
    'RECEIVED',
    'CANCELLED'
);


--
-- Name: PurchaseRequestPriority; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."PurchaseRequestPriority" AS ENUM (
    'LOW',
    'NORMAL',
    'HIGH',
    'URGENT'
);


--
-- Name: PurchaseRequestStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."PurchaseRequestStatus" AS ENUM (
    'DRAFT',
    'SUBMITTED',
    'APPROVED',
    'REJECTED',
    'CONVERTED',
    'CANCELLED'
);


--
-- Name: QuotationStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."QuotationStatus" AS ENUM (
    'DRAFT',
    'SENT',
    'ACCEPTED',
    'REJECTED',
    'EXPIRED',
    'VOID'
);


--
-- Name: RecommendationOption; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."RecommendationOption" AS ENUM (
    'PROCEED_REPAIR',
    'REPLACE_DEVICE',
    'RETURN_UNREPAIRED'
);


--
-- Name: RepairHandoverStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."RepairHandoverStatus" AS ENUM (
    'PENDING',
    'COMPLETED',
    'FAILED'
);


--
-- Name: RepairPath; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."RepairPath" AS ENUM (
    'IN_HOUSE',
    'EXTERNAL'
);


--
-- Name: RepairRequestStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."RepairRequestStatus" AS ENUM (
    'PENDING_INTAKE',
    'PENDING_FRONT_DESK',
    'APPROVED',
    'REJECTED',
    'CONVERTED_TO_JOB'
);


--
-- Name: Role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."Role" AS ENUM (
    'ADMIN',
    'MANAGER',
    'TECH_MANAGER',
    'FINANCE',
    'SALES',
    'SALES_MANAGER',
    'SALES_CORPORATE',
    'SALES_RETAIL',
    'SALES_POS',
    'TECH_FIELD',
    'OPS',
    'TECHNICIAN_INTERNAL',
    'TECHNICIAN_EXTERNAL',
    'FRONT_DESK',
    'INTAKE',
    'OPERATIONS_MANAGER'
);


--
-- Name: SaleBillingMode; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."SaleBillingMode" AS ENUM (
    'CASH',
    'INVOICE'
);


--
-- Name: SaleStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."SaleStatus" AS ENUM (
    'OPEN',
    'PAID',
    'PARTIALLY_RETURNED',
    'RETURNED',
    'VOID'
);


--
-- Name: ServiceType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ServiceType" AS ENUM (
    'HARDWARE',
    'SOFTWARE',
    'BOTH'
);


--
-- Name: SoftwareInstallerSource; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."SoftwareInstallerSource" AS ENUM (
    'CLIENT_PROVIDED_INSTALLER',
    'CLIENT_ACCOUNT_LOGIN',
    'COMPANY_LICENSE',
    'OPEN_SOURCE',
    'OTHER'
);


--
-- Name: StockCountStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."StockCountStatus" AS ENUM (
    'DRAFT',
    'SUBMITTED',
    'APPROVED',
    'CANCELLED'
);


--
-- Name: StockTransactionType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."StockTransactionType" AS ENUM (
    'IN',
    'OUT',
    'ADJUST'
);


--
-- Name: StockTransferStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."StockTransferStatus" AS ENUM (
    'REQUESTED',
    'APPROVED',
    'DISPATCHED',
    'RECEIVED',
    'CANCELLED'
);


--
-- Name: SupplierBillStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."SupplierBillStatus" AS ENUM (
    'DRAFT',
    'POSTED',
    'PART_PAID',
    'PAID',
    'CANCELLED'
);


--
-- Name: TargetEntityType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."TargetEntityType" AS ENUM (
    'USER',
    'INDIVIDUAL',
    'DEPARTMENT',
    'BRANCH',
    'COMPANY'
);


--
-- Name: TargetMetric; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."TargetMetric" AS ENUM (
    'REVENUE',
    'JOBS_COMPLETED',
    'LEADS_CONVERTED',
    'SALES_COUNT',
    'QUOTATIONS_SENT',
    'POS_SALES',
    'CUSTOMER_SATISFACTION',
    'RESPONSE_TIME_HOURS'
);


--
-- Name: TargetPeriod; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."TargetPeriod" AS ENUM (
    'DAILY',
    'WEEKLY',
    'MONTHLY',
    'QUARTERLY',
    'ANNUAL',
    'YEARLY'
);


--
-- Name: TechType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."TechType" AS ENUM (
    'INTERNAL',
    'EXTERNAL_PERMANENT',
    'EXTERNAL_ONE_TIME',
    'FIELD'
);


--
-- Name: TimelineConfidence; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."TimelineConfidence" AS ENUM (
    'FIRM',
    'ESTIMATED',
    'PARTS_DEPENDENT'
);


--
-- Name: UserAccessMode; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."UserAccessMode" AS ENUM (
    'FULL',
    'READ_ONLY'
);


--
-- Name: WorkflowReason; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."WorkflowReason" AS ENUM (
    'NONE',
    'PARTS_PENDING',
    'SPECIALIST_ESCALATION',
    'CLIENT_DECLINED',
    'UNREPAIRABLE',
    'CUSTOMER_CANCELLED',
    'OTHER',
    'CLIENT_APPROVED',
    'CLIENT_APPROVED_PARTS_PENDING',
    'CLIENT_APPROVED_AWAITING_DEVICE'
);


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: Account; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Account" (
    id text NOT NULL,
    "accountId" text NOT NULL,
    "providerId" text NOT NULL,
    "userId" text NOT NULL,
    "accessToken" text,
    "refreshToken" text,
    "idToken" text,
    "accessTokenExpiresAt" timestamp(3) without time zone,
    "refreshTokenExpiresAt" timestamp(3) without time zone,
    scope text,
    password text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: AiFeedback; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiFeedback" (
    id text NOT NULL,
    "orgId" text,
    "userId" text,
    feature text NOT NULL,
    question text NOT NULL,
    answer text NOT NULL,
    rating text NOT NULL,
    comment text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: AiKnowledgeArticle; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiKnowledgeArticle" (
    id text NOT NULL,
    "orgId" text,
    title text NOT NULL,
    module text NOT NULL,
    content text NOT NULL,
    "embeddingJson" text,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: AiOrgSettings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiOrgSettings" (
    "orgId" text NOT NULL,
    "aiEnabled" boolean DEFAULT true NOT NULL,
    "guideEnabled" boolean DEFAULT true NOT NULL,
    "insightsEnabled" boolean DEFAULT true NOT NULL,
    "allowOrgKnowledge" boolean DEFAULT true NOT NULL,
    "allowPromptLogging" boolean DEFAULT true NOT NULL,
    model text,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: AiPromptLog; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AiPromptLog" (
    id text NOT NULL,
    "orgId" text,
    "userId" text,
    feature text NOT NULL,
    "promptVersion" text NOT NULL,
    model text,
    "questionRedacted" text NOT NULL,
    "contextSummary" text,
    mode text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: AuditLog; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AuditLog" (
    id text NOT NULL,
    "jobId" text NOT NULL,
    "userId" text NOT NULL,
    action text NOT NULL,
    detail text,
    "orgId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: BankAccount; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."BankAccount" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    name text NOT NULL,
    "accountNumber" text,
    "bankName" text NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "openingBalance" numeric(18,2) DEFAULT 0 NOT NULL,
    "currentBalance" numeric(18,2) DEFAULT 0 NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "ledgerCode" text
);


--
-- Name: BankTransaction; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."BankTransaction" (
    id text NOT NULL,
    "bankAccountId" text NOT NULL,
    "orgId" text NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    description text NOT NULL,
    amount numeric(18,2) NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    type public."BankTransactionType" NOT NULL,
    reference text,
    "reconciledAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: BillingEvent; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."BillingEvent" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    event text NOT NULL,
    amount numeric(18,2) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    status text NOT NULL,
    "flwTxId" text,
    "txRef" text,
    plan text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: Branch; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Branch" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    name text NOT NULL,
    address text,
    phone text,
    "isDefault" boolean DEFAULT false NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: Campaign; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Campaign" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    name text NOT NULL,
    type public."CampaignType" NOT NULL,
    status public."CampaignStatus" DEFAULT 'DRAFT'::public."CampaignStatus" NOT NULL,
    subject text,
    body text NOT NULL,
    "scheduledAt" timestamp(3) without time zone,
    "startedAt" timestamp(3) without time zone,
    "completedAt" timestamp(3) without time zone,
    "createdById" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: CampaignContact; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CampaignContact" (
    id text NOT NULL,
    "campaignId" text NOT NULL,
    "orgId" text NOT NULL,
    "leadId" text,
    "clientId" text,
    status public."CampaignContactStatus" DEFAULT 'PENDING'::public."CampaignContactStatus" NOT NULL,
    "sentAt" timestamp(3) without time zone,
    "openedAt" timestamp(3) without time zone,
    "repliedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: CashierShift; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CashierShift" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "branchId" text,
    "posSessionId" text,
    "cashierId" text NOT NULL,
    status text DEFAULT 'OPEN'::text NOT NULL,
    "shiftPin" text,
    "openingCash" numeric(18,2) DEFAULT 0 NOT NULL,
    "closingCash" numeric(18,2),
    "openedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "closedAt" timestamp(3) without time zone,
    notes text
);


--
-- Name: ChartOfAccount; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ChartOfAccount" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    type public."AccountType" NOT NULL,
    "parentId" text,
    description text,
    "isSystem" boolean DEFAULT false NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: Client; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Client" (
    id text NOT NULL,
    "fullName" text NOT NULL,
    phone text NOT NULL,
    email text,
    organization text,
    address text,
    notes text,
    "orgId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: ClientMergeRecord; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ClientMergeRecord" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "sourceClientId" text NOT NULL,
    "targetClientId" text NOT NULL,
    "mergedById" text NOT NULL,
    reason text,
    "snapshotJson" text,
    "mergedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: ClientNote; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ClientNote" (
    id text NOT NULL,
    "clientId" text NOT NULL,
    "authorId" text NOT NULL,
    body text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: CommunicationPolicy; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CommunicationPolicy" (
    id text NOT NULL,
    status public."JobStatus" NOT NULL,
    "dashboardEnabled" boolean DEFAULT true NOT NULL,
    "whatsappEnabled" boolean DEFAULT false NOT NULL,
    "emailEnabled" boolean DEFAULT false NOT NULL,
    "templateKey" text,
    "nudge1Hours" integer,
    "nudge2Hours" integer,
    "orgId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: CommunicationTemplate; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CommunicationTemplate" (
    id text NOT NULL,
    key text NOT NULL,
    channel public."OutboundMessageChannel" NOT NULL,
    label text NOT NULL,
    subject text,
    body text NOT NULL,
    variables text,
    "metaTemplateName" text,
    "metaLanguageCode" text,
    "isActive" boolean DEFAULT true NOT NULL,
    "orgId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: CommunicationTemplateVersion; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CommunicationTemplateVersion" (
    id text NOT NULL,
    "orgId" text,
    "templateId" text NOT NULL,
    version integer NOT NULL,
    status text DEFAULT 'DRAFT'::text NOT NULL,
    subject text,
    body text NOT NULL,
    variables text,
    "approvedAt" timestamp(3) without time zone,
    "createdById" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: Complaint; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Complaint" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "complaintNumber" text NOT NULL,
    status public."ComplaintStatus" DEFAULT 'RECEIVED'::public."ComplaintStatus" NOT NULL,
    category public."ComplaintCategory" DEFAULT 'OTHER'::public."ComplaintCategory" NOT NULL,
    channel public."ComplaintChannel" DEFAULT 'WEB'::public."ComplaintChannel" NOT NULL,
    "jobId" text,
    "saleId" text,
    "clientName" text NOT NULL,
    "clientPhone" text NOT NULL,
    "clientEmail" text,
    description text NOT NULL,
    "expectedResolution" text,
    "assignedToId" text,
    "internalNotes" text,
    resolution text,
    "acknowledgedAt" timestamp(3) without time zone,
    "investigatingAt" timestamp(3) without time zone,
    "resolvedAt" timestamp(3) without time zone,
    "closedAt" timestamp(3) without time zone,
    "satisfactionRating" integer,
    "satisfactionComment" text,
    "ratedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "clientId" text
);


--
-- Name: Conversation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Conversation" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    channel text NOT NULL,
    "clientId" text,
    "jobId" text,
    "repairRequestId" text,
    "assignedToId" text,
    status text DEFAULT 'OPEN'::text NOT NULL,
    subject text,
    "lastMessageAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: ConversationMessage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ConversationMessage" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "conversationId" text NOT NULL,
    direction text NOT NULL,
    channel text NOT NULL,
    sender text,
    recipient text,
    body text,
    "outboundMessageId" text,
    "inboundMessageId" text,
    "providerMessageId" text,
    "sentAt" timestamp(3) without time zone,
    "receivedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: CreditNote; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CreditNote" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "saleId" text,
    "invoiceId" text,
    "creditNoteNumber" text NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    "totalAmount" numeric(18,2) NOT NULL,
    "issuedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    reason text,
    "itemsReceivedBackAt" timestamp(3) without time zone,
    "itemsReceivedBackById" text,
    "itemsReceivedBackNote" text,
    "createdById" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: CreditNoteItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CreditNoteItem" (
    id text NOT NULL,
    "creditNoteId" text NOT NULL,
    "partId" text,
    description text NOT NULL,
    quantity numeric(18,2) NOT NULL,
    "unitPrice" numeric(18,2) NOT NULL,
    "lineTotal" numeric(18,2) NOT NULL,
    "saleUomFactor" numeric(18,6),
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: CustomerApproval; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CustomerApproval" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "jobId" text NOT NULL,
    "approvalType" text NOT NULL,
    status text DEFAULT 'PENDING'::text NOT NULL,
    amount numeric(18,2),
    currency text,
    "exchangeRateToBase" numeric(12,6),
    "requestedById" text,
    "respondedByName" text,
    "responseNote" text,
    "requestedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "respondedAt" timestamp(3) without time zone
);


--
-- Name: CustomerConsent; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."CustomerConsent" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "clientId" text NOT NULL,
    "consentType" text NOT NULL,
    channel text,
    granted boolean DEFAULT true NOT NULL,
    source text,
    "capturedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "expiresAt" timestamp(3) without time zone,
    note text
);


--
-- Name: DeliveryNote; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."DeliveryNote" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "saleId" text,
    "invoiceId" text,
    "deliveryNoteNumber" text NOT NULL,
    "deliveredAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "deliveryMethod" public."DeliveryMethod",
    "deliveredByName" text NOT NULL,
    "receivedByName" text NOT NULL,
    "receivedBySignatureText" text,
    note text,
    "createdById" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: DeliveryNoteItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."DeliveryNoteItem" (
    id text NOT NULL,
    "deliveryNoteId" text NOT NULL,
    "saleItemId" text,
    "partId" text,
    description text NOT NULL,
    quantity integer NOT NULL
);


--
-- Name: Department; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Department" (
    id text NOT NULL,
    "orgId" text,
    name text NOT NULL,
    code text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: Device; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Device" (
    id text NOT NULL,
    "clientId" text NOT NULL,
    "orgId" text NOT NULL,
    "deviceType" public."DeviceType" NOT NULL,
    brand text NOT NULL,
    model text NOT NULL,
    "serialOrImei" text,
    accessories text,
    "physicalNotes" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: DeviceSpecification; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."DeviceSpecification" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "deviceId" text NOT NULL,
    key text NOT NULL,
    value text NOT NULL,
    source text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: DiagnosisReport; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."DiagnosisReport" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "jobId" text NOT NULL,
    "authorId" text,
    visibility text DEFAULT 'INTERNAL'::text NOT NULL,
    summary text NOT NULL,
    findings text,
    "recommendedWork" text,
    "riskNotes" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: DocumentBrandingSettings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."DocumentBrandingSettings" (
    id text NOT NULL,
    "orgId" text,
    "companyName" text DEFAULT 'Eagle Info Solutions'::text NOT NULL,
    "companyTagline" text,
    "companyAddressLine1" text DEFAULT 'Nalubega Complex, 1st Floor'::text NOT NULL,
    "companyAddressLine2" text DEFAULT 'Shop L28, Bombo Road Opposite Watoto Church'::text NOT NULL,
    "companyContacts" text DEFAULT '+256772 006 344 | +256754 006 344'::text NOT NULL,
    "companyEmail" text,
    "companyWebsite" text,
    "companyTaxId" text,
    "companyLogoUrl" text,
    "companyLogoKey" text,
    "documentTitle" text DEFAULT 'Job Card'::text NOT NULL,
    "quotePrefix" text DEFAULT 'EIS'::text NOT NULL,
    "quoteFormat" text DEFAULT '{PREFIX} {M}/{YYYY}/{SEQ}'::text NOT NULL,
    "quoteValidityDays" integer DEFAULT 30 NOT NULL,
    "sequencePadLength" integer DEFAULT 4 NOT NULL,
    "vatDefaultApplicable" boolean DEFAULT false NOT NULL,
    "vatRatePercent" numeric(12,6) DEFAULT 18 NOT NULL,
    "vatInclusive" boolean DEFAULT false NOT NULL,
    "vatLabel" text DEFAULT 'VAT'::text NOT NULL,
    "termsText" text DEFAULT 'We supply equipment and carry out repairs; only the terms relevant to this document apply.
Goods are subject to stock availability and carry the manufacturer warranty only, where applicable.
Repair work is carried out only after approval is recorded, and parts availability may affect the timeline.
Pre-existing or hidden faults may affect the outcome of a repair.
Uncollected devices may attract storage fees after notice.'::text NOT NULL,
    "footerText" text DEFAULT 'Powered by Duuka Pro Max — Eagle Info''s repair & business management platform. care.eagleinfosolutions.com'::text NOT NULL,
    "paymentInstructions" text DEFAULT ''::text NOT NULL,
    "paymentAccounts" text DEFAULT ''::text NOT NULL,
    "signatureCompanyLabel" text DEFAULT 'Signed by: Eagle Info Solutions'::text NOT NULL,
    "signatureClientLabel" text DEFAULT 'Signed by: Client'::text NOT NULL,
    "primaryColor" text DEFAULT '#000000'::text NOT NULL,
    "secondaryColor" text DEFAULT '#D4AF37'::text NOT NULL,
    "accentColor" text DEFAULT '#D4AF37'::text NOT NULL,
    "backgroundColor" text DEFAULT '#FFFFFF'::text NOT NULL,
    "surfaceColor" text DEFAULT '#F5F5F5'::text NOT NULL,
    "borderColor" text DEFAULT '#E5E5E5'::text NOT NULL,
    "invoiceTemplateKey" text DEFAULT 'invoice_classic'::text NOT NULL,
    "quotationTemplateKey" text DEFAULT 'quote_classic'::text NOT NULL,
    "jobCardTemplateKey" text DEFAULT 'job_card_classic'::text NOT NULL,
    "receiptTemplateKey" text DEFAULT 'receipt_classic'::text NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: DocumentSequence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."DocumentSequence" (
    id text NOT NULL,
    "orgId" text,
    type text NOT NULL,
    year integer NOT NULL,
    value integer DEFAULT 0 NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    month integer DEFAULT 0 NOT NULL
);


--
-- Name: DocumentTaxLine; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."DocumentTaxLine" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "documentType" text NOT NULL,
    "documentId" text NOT NULL,
    "taxLabel" text NOT NULL,
    "taxRate" numeric(12,6) NOT NULL,
    "taxableAmount" numeric(18,2) NOT NULL,
    "taxAmount" numeric(18,2) NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: Expense; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Expense" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "expenseNumber" text NOT NULL,
    category public."ExpenseCategory" DEFAULT 'OTHER'::public."ExpenseCategory" NOT NULL,
    description text NOT NULL,
    amount numeric(18,2) NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    "paidAt" timestamp(3) without time zone,
    method public."PaymentMethod",
    "supplierId" text,
    "branchId" text,
    reference text,
    notes text,
    "createdById" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "dueAt" timestamp(3) without time zone,
    "paidAmount" numeric(18,2) DEFAULT 0 NOT NULL
);


--
-- Name: ExpensePayment; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ExpensePayment" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "expenseId" text NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    amount numeric(18,2) NOT NULL,
    method public."PaymentMethod" DEFAULT 'CASH'::public."PaymentMethod" NOT NULL,
    reference text,
    "paidAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    note text,
    "createdById" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: FieldVisit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."FieldVisit" (
    id text NOT NULL,
    "orgId" text,
    "branchId" text,
    "jobId" text,
    "assignedToId" text NOT NULL,
    "scheduledById" text NOT NULL,
    type public."FieldVisitType" NOT NULL,
    status public."FieldVisitStatus" DEFAULT 'SCHEDULED'::public."FieldVisitStatus" NOT NULL,
    "scheduledAt" timestamp(3) without time zone NOT NULL,
    "startedAt" timestamp(3) without time zone,
    "arrivedAt" timestamp(3) without time zone,
    "completedAt" timestamp(3) without time zone,
    address text NOT NULL,
    "gpsLat" double precision,
    "gpsLng" double precision,
    "contactName" text,
    "contactPhone" text,
    notes text,
    "outcomeNotes" text,
    "signoffName" text,
    "signoffAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: FileAsset; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."FileAsset" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "ownerType" text NOT NULL,
    "ownerId" text NOT NULL,
    url text NOT NULL,
    "storageKey" text,
    "fileName" text,
    "mimeType" text,
    "sizeBytes" integer,
    label text,
    visibility text DEFAULT 'INTERNAL'::text NOT NULL,
    "uploadedById" text,
    "deletedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: FxReferenceRate; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."FxReferenceRate" (
    id text NOT NULL,
    base text NOT NULL,
    quote text NOT NULL,
    rate numeric(12,6) NOT NULL,
    source text NOT NULL,
    "fetchedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: GoodsReceived; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."GoodsReceived" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "grnNumber" text NOT NULL,
    status public."GoodsReceivedStatus" DEFAULT 'POSTED'::public."GoodsReceivedStatus" NOT NULL,
    "supplierId" text NOT NULL,
    "poId" text,
    "locationId" text NOT NULL,
    "receivedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    note text,
    "createdById" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: GoodsReceivedItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."GoodsReceivedItem" (
    id text NOT NULL,
    "grnId" text NOT NULL,
    "poItemId" text,
    "partId" text,
    description text NOT NULL,
    quantity integer NOT NULL,
    "unitCost" numeric(18,2) NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: InboundMessage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."InboundMessage" (
    id text NOT NULL,
    wamid text NOT NULL,
    "from" text NOT NULL,
    body text,
    "mediaType" text,
    "mediaId" text,
    "mediaCaption" text,
    "timestamp" timestamp(3) without time zone NOT NULL,
    "clientId" text,
    "jobId" text,
    "orgId" text,
    "isRead" boolean DEFAULT false NOT NULL,
    "readAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: InventoryCategory; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."InventoryCategory" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    name text NOT NULL,
    "parentId" text,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: Invoice; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Invoice" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "jobId" text,
    "clientId" text,
    "invoiceType" public."InvoiceType" DEFAULT 'REPAIR'::public."InvoiceType" NOT NULL,
    subject text,
    "dueDate" timestamp(3) without time zone,
    "invoiceNumber" text NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    status public."InvoiceStatus" DEFAULT 'ISSUED'::public."InvoiceStatus" NOT NULL,
    "issuedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "totalAmount" numeric(18,2) NOT NULL,
    "paidAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "paidAt" timestamp(3) without time zone,
    notes text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: InvoiceAttachment; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."InvoiceAttachment" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "invoiceId" text NOT NULL,
    "fileName" text NOT NULL,
    "filePath" text NOT NULL,
    "fileSize" integer NOT NULL,
    "mimeType" text,
    "uploadedById" text,
    "uploadedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: InvoiceLine; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."InvoiceLine" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "invoiceId" text NOT NULL,
    "sourceType" text,
    "sourceId" text,
    description text NOT NULL,
    quantity numeric(18,3) DEFAULT 1 NOT NULL,
    "unitPrice" numeric(18,2) NOT NULL,
    "discountAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "taxAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "lineTotal" numeric(18,2) NOT NULL,
    "saleUomFactor" numeric(18,6),
    "costAtSale" numeric(18,2),
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: Job; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Job" (
    id text NOT NULL,
    "jobNumber" text NOT NULL,
    status public."JobStatus" DEFAULT 'RECEIVED'::public."JobStatus" NOT NULL,
    "repairPath" public."RepairPath",
    "orgId" text NOT NULL,
    "branchId" text,
    "clientId" text NOT NULL,
    "deviceId" text,
    "createdById" text NOT NULL,
    "assignedToId" text,
    "deviceType" public."DeviceType" NOT NULL,
    brand text NOT NULL,
    model text NOT NULL,
    "serialOrImei" text,
    accessories text,
    "physicalNotes" text,
    "serviceType" public."ServiceType" DEFAULT 'HARDWARE'::public."ServiceType" NOT NULL,
    "softwareOsInstall" boolean DEFAULT false NOT NULL,
    "softwareDriversUpdates" boolean DEFAULT false NOT NULL,
    "softwareDataBackupRestore" boolean DEFAULT false NOT NULL,
    "softwareAccountSetup" boolean DEFAULT false NOT NULL,
    "softwarePerformanceTune" boolean DEFAULT false NOT NULL,
    "softwareThirdPartyApps" boolean DEFAULT false NOT NULL,
    "softwareRequestedNotes" text,
    "softwareLicenseAttested" boolean DEFAULT false NOT NULL,
    "softwareInstallerSource" public."SoftwareInstallerSource",
    "softwareInstallerSourceNote" text,
    "issueDescription" text NOT NULL,
    "workflowReason" public."WorkflowReason" DEFAULT 'NONE'::public."WorkflowReason" NOT NULL,
    "statusNote" text,
    "diagnosisNotes" text,
    "externalDiagnosis" text,
    "recommendedRepair" text,
    "recommendationOption" public."RecommendationOption",
    "communicationStatus" public."CommunicationStatus" DEFAULT 'NONE'::public."CommunicationStatus" NOT NULL,
    "clientConversationNote" text,
    "lastClientContactAt" timestamp(3) without time zone,
    "partsNeeded" text,
    "costEstimate" numeric(18,2),
    "finalCost" numeric(18,2),
    "vatApplicable" boolean DEFAULT true NOT NULL,
    "externalTechFee" numeric(18,2),
    "externalPaid" boolean DEFAULT false NOT NULL,
    "externalPaidAt" timestamp(3) without time zone,
    "externalPaidById" text,
    "externalPaymentRef" text,
    "clientPaid" boolean DEFAULT false NOT NULL,
    "clientPaidAt" timestamp(3) without time zone,
    "clientPaidById" text,
    "clientPaymentRef" text,
    "invoiceNumber" text,
    "invoiceIssuedAt" timestamp(3) without time zone,
    "clientApproved" boolean,
    "approvalDate" timestamp(3) without time zone,
    "quotedAt" timestamp(3) without time zone,
    "quotationNumber" text,
    "repairTimeline" text,
    "timelineMinMinutes" integer,
    "timelineMaxMinutes" integer,
    "timelineConfidence" public."TimelineConfidence",
    "timelineNote" text,
    "technicianNotes" text,
    "workDone" text,
    "partsReplaced" text,
    "receivedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "completedAt" timestamp(3) without time zone,
    "warrantyMonths" integer,
    "warrantyExpiresAt" timestamp(3) without time zone,
    "deliveredAt" timestamp(3) without time zone,
    "deliveryMethod" public."DeliveryMethod",
    "deliveredTo" text,
    "closedAt" timestamp(3) without time zone,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: JobAssignmentHistory; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."JobAssignmentHistory" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "jobId" text NOT NULL,
    "assignedToId" text,
    "assignedById" text,
    "assignmentType" text DEFAULT 'PRIMARY'::text NOT NULL,
    "startedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "endedAt" timestamp(3) without time zone,
    note text
);


--
-- Name: JobStatusHistory; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."JobStatusHistory" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "jobId" text NOT NULL,
    "fromStatus" text,
    "toStatus" text NOT NULL,
    reason text,
    "changedById" text,
    "changedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "metadataJson" text
);


--
-- Name: JournalEntry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."JournalEntry" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "entryNumber" text NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    description text NOT NULL,
    reference text,
    status public."JournalEntryStatus" DEFAULT 'DRAFT'::public."JournalEntryStatus" NOT NULL,
    "totalAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "createdById" text NOT NULL,
    "postedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: JournalLine; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."JournalLine" (
    id text NOT NULL,
    "journalEntryId" text NOT NULL,
    "accountId" text NOT NULL,
    debit numeric(18,2) DEFAULT 0 NOT NULL,
    credit numeric(18,2) DEFAULT 0 NOT NULL,
    description text
);


--
-- Name: Lead; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Lead" (
    id text NOT NULL,
    "orgId" text,
    "branchId" text,
    "fullName" text NOT NULL,
    phone text NOT NULL,
    email text,
    organization text,
    interest text,
    source public."LeadSource" DEFAULT 'WALK_IN'::public."LeadSource" NOT NULL,
    status public."LeadStatus" DEFAULT 'NEW'::public."LeadStatus" NOT NULL,
    "estimatedValue" numeric(18,2),
    score integer DEFAULT 0 NOT NULL,
    notes text,
    "lostReason" text,
    "clientId" text,
    "assignedToId" text,
    "createdById" text,
    "convertedAt" timestamp(3) without time zone,
    "closedAt" timestamp(3) without time zone,
    "followUpAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: LeadActivity; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."LeadActivity" (
    id text NOT NULL,
    "leadId" text NOT NULL,
    "userId" text NOT NULL,
    type text NOT NULL,
    note text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: Notification; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Notification" (
    id text NOT NULL,
    type public."NotificationType" NOT NULL,
    title text NOT NULL,
    message text NOT NULL,
    "jobId" text,
    "userId" text,
    channel public."NotificationChannel" DEFAULT 'DASHBOARD'::public."NotificationChannel" NOT NULL,
    "isRead" boolean DEFAULT false NOT NULL,
    "readAt" timestamp(3) without time zone,
    "orgId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: NotificationPreferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."NotificationPreferences" (
    id text NOT NULL,
    "userId" text NOT NULL,
    "notifyStatusChange" boolean DEFAULT true NOT NULL,
    "notifyApprovalNeeded" boolean DEFAULT true NOT NULL,
    "notifyJobAssigned" boolean DEFAULT true NOT NULL,
    "notifyEstimateSubmitted" boolean DEFAULT true NOT NULL,
    "notifyPaymentReceived" boolean DEFAULT true NOT NULL,
    "notifyPayoutGenerated" boolean DEFAULT true NOT NULL,
    "notifyTimelineUpdated" boolean DEFAULT true NOT NULL,
    "notifyDelayNote" boolean DEFAULT true NOT NULL,
    "notifyStockAlert" boolean DEFAULT true NOT NULL,
    "notifyJobCreated" boolean DEFAULT true NOT NULL,
    "notifyRepairRequest" boolean DEFAULT true NOT NULL,
    "notifyQuotationStatus" boolean DEFAULT true NOT NULL,
    "notifyLeadStatus" boolean DEFAULT true NOT NULL,
    "notifyPurchaseRequest" boolean DEFAULT true NOT NULL,
    "notifyStockMovement" boolean DEFAULT true NOT NULL,
    "notifyFieldVisit" boolean DEFAULT true NOT NULL,
    "notifyCreditNote" boolean DEFAULT true NOT NULL,
    "whatsappEnabled" boolean DEFAULT true NOT NULL,
    "emailEnabled" boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: OneTimeExternalTechAssignment; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."OneTimeExternalTechAssignment" (
    id text NOT NULL,
    "jobId" text NOT NULL,
    "technicianName" text NOT NULL,
    phone text NOT NULL,
    specialization text,
    "agreedRepairCost" numeric(18,2),
    "partsNotes" text,
    "expectedPartsCost" numeric(18,2),
    "assignedAt" timestamp(3) without time zone NOT NULL,
    "expectedReturnAt" timestamp(3) without time zone,
    "returnedAt" timestamp(3) without time zone,
    instructions text,
    "progressNotes" text,
    "finalOutcome" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: OrgFeatureEntitlement; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."OrgFeatureEntitlement" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    feature text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    "limitValue" double precision,
    "metadataJson" text,
    "startsAt" timestamp(3) without time zone,
    "endsAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: OrgModuleGrant; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."OrgModuleGrant" (
    "orgId" text NOT NULL,
    module public."OrgModule" NOT NULL
);


--
-- Name: OrgSubscriptionEvent; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."OrgSubscriptionEvent" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    provider text NOT NULL,
    "eventType" text NOT NULL,
    "providerEventId" text,
    plan text,
    status text,
    amount numeric(18,2),
    currency text,
    "payloadJson" text,
    "occurredAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: OrgUsageSnapshot; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."OrgUsageSnapshot" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "periodKey" text NOT NULL,
    metric text NOT NULL,
    value double precision NOT NULL,
    "capturedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "metadataJson" text
);


--
-- Name: OrgWhatsAppConfig; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."OrgWhatsAppConfig" (
    "orgId" text NOT NULL,
    "businessNumber" text NOT NULL,
    "phoneNumberId" text NOT NULL,
    "accessToken" text NOT NULL,
    "businessAccountId" text,
    provider text DEFAULT 'meta'::text NOT NULL,
    "atApiKey" text,
    "atUsername" text,
    "atSenderId" text,
    "smsFallback" boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: Organization; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Organization" (
    id text NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    plan public."OrgPlan" DEFAULT 'STARTER'::public."OrgPlan" NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "billingStatus" public."OrgBillingStatus" DEFAULT 'TRIALING'::public."OrgBillingStatus" NOT NULL,
    "flwCustomerId" text,
    "flwSubscriptionId" text,
    "flwPlanId" text,
    "trialEndsAt" timestamp(3) without time zone,
    "planRenewsAt" timestamp(3) without time zone,
    "planCancelledAt" timestamp(3) without time zone,
    "aiModel" text,
    "baseCurrency" text DEFAULT 'UGX'::text NOT NULL,
    "supportedCurrencies" text DEFAULT 'UGX'::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: OutboundMessage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."OutboundMessage" (
    id text NOT NULL,
    channel public."OutboundMessageChannel" NOT NULL,
    status public."OutboundMessageStatus" DEFAULT 'PENDING'::public."OutboundMessageStatus" NOT NULL,
    type public."OutboundMessageType" NOT NULL,
    "to" text NOT NULL,
    subject text,
    body text NOT NULL,
    "templateKey" text,
    "templateVars" text,
    "metaTemplateName" text,
    "metaTemplateLanguage" text,
    "metaTemplateVars" text,
    provider text,
    "providerMessageId" text,
    "providerDeliveryStatus" text,
    "providerDeliveryAt" timestamp(3) without time zone,
    "providerDeliveryErrorCode" text,
    "providerDeliveryError" text,
    "attemptCount" integer DEFAULT 0 NOT NULL,
    "lastAttemptAt" timestamp(3) without time zone,
    "nextAttemptAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "sentAt" timestamp(3) without time zone,
    "lastErrorCode" text,
    "lastError" text,
    "lockedAt" timestamp(3) without time zone,
    "repairRequestId" text,
    "jobId" text,
    "invoiceId" text,
    "clientId" text,
    "reminderStage" text,
    "orgId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: Part; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Part" (
    id text NOT NULL,
    sku text NOT NULL,
    name text NOT NULL,
    manufacturer text,
    "unitCost" numeric(18,2),
    "sellingPrice" numeric(18,2),
    category text,
    description text,
    taxable boolean DEFAULT true NOT NULL,
    "taxRate" numeric(12,6),
    "baseUom" text,
    "saleUom" text,
    "purchaseUom" text,
    "saleUomFactor" numeric(18,6),
    "purchaseUomFactor" numeric(18,6),
    "qtyOnHand" numeric(18,3) DEFAULT 0 NOT NULL,
    "qtyReserved" integer DEFAULT 0 NOT NULL,
    "reorderLevel" integer DEFAULT 0 NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "orgId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "shortDescription" text
);


--
-- Name: PartLocationStock; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PartLocationStock" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "partId" text NOT NULL,
    "locationId" text NOT NULL,
    "qtyOnHand" integer DEFAULT 0 NOT NULL,
    "qtyReserved" integer DEFAULT 0 NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: PartReservation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PartReservation" (
    id text NOT NULL,
    "jobId" text NOT NULL,
    "partId" text NOT NULL,
    quantity integer NOT NULL,
    status public."PartReservationStatus" DEFAULT 'RESERVED'::public."PartReservationStatus" NOT NULL,
    "unitCostSnapshot" numeric(18,2),
    "reservedById" text,
    "reservedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "consumedAt" timestamp(3) without time zone,
    "releasedAt" timestamp(3) without time zone,
    note text
);


--
-- Name: PartStockTransaction; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PartStockTransaction" (
    id text NOT NULL,
    "partId" text NOT NULL,
    type public."StockTransactionType" NOT NULL,
    quantity numeric(18,3) NOT NULL,
    reason text,
    "orgId" text,
    "locationId" text,
    "unitCost" numeric(18,2),
    "sourceType" text,
    "sourceId" text,
    "jobId" text,
    "saleId" text,
    "createdById" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: Payment; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Payment" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "invoiceId" text,
    "saleId" text,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    amount numeric(18,2) NOT NULL,
    method public."PaymentMethod" DEFAULT 'CASH'::public."PaymentMethod" NOT NULL,
    kind text DEFAULT 'PAYMENT'::text NOT NULL,
    reference text,
    "receivedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "createdById" text,
    note text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: PaymentAllocation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PaymentAllocation" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "paymentId" text NOT NULL,
    "targetType" text NOT NULL,
    "targetId" text NOT NULL,
    amount numeric(18,2) NOT NULL,
    "allocatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    note text
);


--
-- Name: PaymentReminderSettings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PaymentReminderSettings" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    "dryRun" boolean DEFAULT true NOT NULL,
    "paymentTermsDays" integer DEFAULT 30 NOT NULL,
    "manualReviewAbove" numeric(18,2) DEFAULT 2000000 NOT NULL,
    "statementForMultiInvoice" boolean DEFAULT true NOT NULL,
    "quietHourStart" integer DEFAULT 8 NOT NULL,
    "quietHourEnd" integer DEFAULT 20 NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: Photo; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Photo" (
    id text NOT NULL,
    "jobId" text NOT NULL,
    url text NOT NULL,
    label text,
    "orgId" text,
    visibility text DEFAULT 'INTERNAL'::text NOT NULL,
    "storageKey" text,
    "mimeType" text,
    "uploadedById" text,
    "uploadedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: PlatformSetting; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PlatformSetting" (
    key text NOT NULL,
    value text NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: PortalSession; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PortalSession" (
    id text NOT NULL,
    token text NOT NULL,
    "portalUserId" text NOT NULL,
    "expiresAt" timestamp(3) without time zone NOT NULL,
    "ipAddress" text,
    "userAgent" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: PortalUser; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PortalUser" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "clientId" text NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    phone text,
    department text,
    "position" text,
    role public."PortalRole" DEFAULT 'IT_OFFICER'::public."PortalRole" NOT NULL,
    "passwordHash" text,
    "isActive" boolean DEFAULT true NOT NULL,
    "mustChangePassword" boolean DEFAULT false NOT NULL,
    "lastLoginAt" timestamp(3) without time zone,
    "createdById" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: PortalUserClient; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PortalUserClient" (
    id text NOT NULL,
    "portalUserId" text NOT NULL,
    "clientId" text NOT NULL,
    "orgId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: PosSession; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PosSession" (
    id text NOT NULL,
    "orgId" text,
    "branchId" text,
    "operatorId" text NOT NULL,
    status public."PosSessionStatus" DEFAULT 'OPEN'::public."PosSessionStatus" NOT NULL,
    "openingFloat" numeric(18,2) DEFAULT 0 NOT NULL,
    "closingCash" numeric(18,2),
    "cashTotal" numeric(18,2) DEFAULT 0 NOT NULL,
    "cardTotal" numeric(18,2) DEFAULT 0 NOT NULL,
    "mobileTotal" numeric(18,2) DEFAULT 0 NOT NULL,
    "totalSales" numeric(18,2) DEFAULT 0 NOT NULL,
    "salesCount" integer DEFAULT 0 NOT NULL,
    "actualClosingBalance" numeric(18,2),
    "openedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "closedAt" timestamp(3) without time zone,
    notes text
);


--
-- Name: PurchaseOrder; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PurchaseOrder" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "supplierId" text NOT NULL,
    status public."PurchaseOrderStatus" DEFAULT 'DRAFT'::public."PurchaseOrderStatus" NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    reference text,
    "orderedAt" timestamp(3) without time zone,
    "expectedAt" timestamp(3) without time zone,
    "receivedAt" timestamp(3) without time zone,
    notes text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: PurchaseOrderItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PurchaseOrderItem" (
    id text NOT NULL,
    "poId" text NOT NULL,
    "partId" text,
    description text NOT NULL,
    "qtyOrdered" integer NOT NULL,
    "qtyReceived" integer DEFAULT 0 NOT NULL,
    "unitCost" numeric(18,2) NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: PurchaseRequest; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PurchaseRequest" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "requestNumber" text NOT NULL,
    status public."PurchaseRequestStatus" DEFAULT 'SUBMITTED'::public."PurchaseRequestStatus" NOT NULL,
    priority public."PurchaseRequestPriority" DEFAULT 'NORMAL'::public."PurchaseRequestPriority" NOT NULL,
    "supplierId" text,
    "neededBy" timestamp(3) without time zone,
    reason text,
    notes text,
    "requestedById" text NOT NULL,
    "reviewedById" text,
    "reviewedAt" timestamp(3) without time zone,
    "reviewNote" text,
    "convertedPoId" text,
    "convertedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: PurchaseRequestItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."PurchaseRequestItem" (
    id text NOT NULL,
    "requestId" text NOT NULL,
    "partId" text,
    description text NOT NULL,
    quantity integer NOT NULL,
    "estimatedUnitCost" numeric(18,2),
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: QualityCheck; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."QualityCheck" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "jobId" text NOT NULL,
    "checkedById" text,
    status text DEFAULT 'PENDING'::text NOT NULL,
    "checklistJson" text,
    notes text,
    "checkedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: Quotation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Quotation" (
    id text NOT NULL,
    "orgId" text,
    "quoteNumber" text NOT NULL,
    status public."QuotationStatus" DEFAULT 'DRAFT'::public."QuotationStatus" NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    "leadId" text,
    "clientId" text,
    "jobId" text,
    subtotal numeric(18,2) DEFAULT 0 NOT NULL,
    "discountAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "vatAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "taxLabel" text,
    "taxRate" numeric(12,6),
    "totalAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    notes text,
    "issueDate" timestamp(3) without time zone,
    "validUntil" timestamp(3) without time zone,
    "sentAt" timestamp(3) without time zone,
    "acceptedAt" timestamp(3) without time zone,
    "rejectedAt" timestamp(3) without time zone,
    "createdById" text,
    "approvedById" text,
    "convertedToInvoiceId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: QuotationItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."QuotationItem" (
    id text NOT NULL,
    "quotationId" text NOT NULL,
    "partId" text,
    description text NOT NULL,
    quantity integer NOT NULL,
    "unitPrice" numeric(18,2) NOT NULL,
    discount numeric(18,2) DEFAULT 0 NOT NULL,
    "lineTotal" numeric(18,2) NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: RateLimit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."RateLimit" (
    key text NOT NULL,
    count integer NOT NULL,
    "resetAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: Receipt; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Receipt" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "receiptNumber" text NOT NULL,
    "paymentId" text,
    "saleId" text,
    "invoiceId" text,
    "branchId" text,
    "clientId" text,
    amount numeric(18,2) NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    "issuedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "issuedById" text,
    "voidedAt" timestamp(3) without time zone,
    "voidReason" text
);


--
-- Name: RecurringExpense; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."RecurringExpense" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    description text NOT NULL,
    category public."ExpenseCategory" DEFAULT 'OTHER'::public."ExpenseCategory" NOT NULL,
    amount numeric(18,2) NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "supplierId" text,
    frequency text NOT NULL,
    "nextDueAt" timestamp(3) without time zone NOT NULL,
    "lastIssuedAt" timestamp(3) without time zone,
    "isActive" boolean DEFAULT true NOT NULL,
    "autoIssue" boolean DEFAULT true NOT NULL,
    notes text,
    "createdById" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: RecurringInvoice; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."RecurringInvoice" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "clientId" text NOT NULL,
    subject text NOT NULL,
    "invoiceType" public."InvoiceType" DEFAULT 'SERVICE'::public."InvoiceType" NOT NULL,
    frequency text NOT NULL,
    "nextDueAt" timestamp(3) without time zone NOT NULL,
    "lastIssuedAt" timestamp(3) without time zone,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    notes text,
    "isActive" boolean DEFAULT true NOT NULL,
    "autoIssue" boolean DEFAULT false NOT NULL,
    "createdById" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: RecurringInvoiceItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."RecurringInvoiceItem" (
    id text NOT NULL,
    "recurringInvoiceId" text NOT NULL,
    description text NOT NULL,
    quantity numeric(18,3) DEFAULT 1 NOT NULL,
    "unitPrice" numeric(18,2) NOT NULL,
    "discountAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "lineTotal" numeric(18,2) NOT NULL
);


--
-- Name: Refund; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Refund" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "saleId" text,
    "invoiceId" text,
    "creditNoteId" text,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    amount numeric(18,2) NOT NULL,
    method public."PaymentMethod" DEFAULT 'CASH'::public."PaymentMethod" NOT NULL,
    reference text,
    "refundedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "createdById" text NOT NULL,
    note text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: ReorderRule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ReorderRule" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "partId" text NOT NULL,
    "locationId" text,
    "minQty" integer DEFAULT 0 NOT NULL,
    "targetQty" integer DEFAULT 0 NOT NULL,
    "preferredSupplierId" text,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: RepairMessage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."RepairMessage" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "jobId" text NOT NULL,
    "clientId" text,
    "authorType" text NOT NULL,
    "authorId" text,
    "authorName" text NOT NULL,
    body text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: RepairRequest; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."RepairRequest" (
    id text NOT NULL,
    "requestNumber" text NOT NULL,
    "requestStatus" public."RepairRequestStatus" DEFAULT 'PENDING_FRONT_DESK'::public."RepairRequestStatus" NOT NULL,
    "handoverStatus" public."RepairHandoverStatus" DEFAULT 'PENDING'::public."RepairHandoverStatus" NOT NULL,
    "orgId" text,
    "customerName" text NOT NULL,
    phone text NOT NULL,
    email text,
    "preferredContactMethod" public."ContactMethod" DEFAULT 'WHATSAPP'::public."ContactMethod" NOT NULL,
    "deviceType" public."DeviceType" NOT NULL,
    brand text NOT NULL,
    model text,
    "serialNumber" text,
    "problemDescription" text NOT NULL,
    "handoverMethod" public."HandoverMethod" NOT NULL,
    "preferredDropoffDate" text,
    "preferredDropoffTime" text,
    "dropoffNotes" text,
    "deliveryPersonName" text,
    "deliveryPersonPhone" text,
    "deliveryCompany" text,
    "dispatchDate" text,
    "expectedArrivalTime" text,
    "deliveryTrackingReference" text,
    "deliveryFeeResponsibility" text,
    "deliveryNotes" text,
    "pickupAddress" text,
    "pickupLandmark" text,
    "preferredPickupDate" text,
    "preferredPickupTime" text,
    "alternateContactPerson" text,
    "alternateContactPhone" text,
    "pickupNotes" text,
    "linkedJobId" text,
    "clientId" text,
    "submittedByPortalUserId" text,
    "submissionIp" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: RepairRequestSequence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."RepairRequestSequence" (
    id text NOT NULL,
    "orgId" text,
    year integer NOT NULL,
    value integer DEFAULT 0 NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: RepairTask; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."RepairTask" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "jobId" text NOT NULL,
    title text NOT NULL,
    description text,
    status text DEFAULT 'PENDING'::text NOT NULL,
    priority text DEFAULT 'NORMAL'::text NOT NULL,
    "assignedToId" text,
    "dueAt" timestamp(3) without time zone,
    "completedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: Sale; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Sale" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "branchId" text,
    "clientId" text,
    "posSessionId" text,
    status public."SaleStatus" DEFAULT 'OPEN'::public."SaleStatus" NOT NULL,
    "saleNumber" text NOT NULL,
    "billingMode" public."SaleBillingMode" DEFAULT 'CASH'::public."SaleBillingMode" NOT NULL,
    "invoiceNumber" text,
    "invoicedAt" timestamp(3) without time zone,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    subtotal numeric(18,2) DEFAULT 0 NOT NULL,
    "discountAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "vatAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "taxApplicable" boolean DEFAULT false NOT NULL,
    "totalAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "paidAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "paidAt" timestamp(3) without time zone,
    notes text,
    "createdById" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    name text
);


--
-- Name: SaleItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SaleItem" (
    id text NOT NULL,
    "saleId" text NOT NULL,
    "partId" text,
    description text NOT NULL,
    quantity integer DEFAULT 1 NOT NULL,
    "unitPrice" numeric(18,2) NOT NULL,
    "lineTotal" numeric(18,2) NOT NULL,
    "saleUomFactor" numeric(18,6),
    "costAtSale" numeric(18,2),
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: SalesTarget; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SalesTarget" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "userId" text,
    "departmentId" text,
    "branchId" text,
    "setById" text,
    "entityType" public."TargetEntityType" DEFAULT 'COMPANY'::public."TargetEntityType" NOT NULL,
    metric public."TargetMetric" DEFAULT 'REVENUE'::public."TargetMetric" NOT NULL,
    period text NOT NULL,
    "periodLabel" text,
    "targetRevenue" numeric(18,2) DEFAULT 0 NOT NULL,
    "targetJobs" integer DEFAULT 0 NOT NULL,
    "targetValue" double precision DEFAULT 0 NOT NULL,
    "actualValue" double precision DEFAULT 0 NOT NULL,
    notes text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: Session; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Session" (
    id text NOT NULL,
    "expiresAt" timestamp(3) without time zone NOT NULL,
    token text NOT NULL,
    "ipAddress" text,
    "userAgent" text,
    "userId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: SmsUsage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SmsUsage" (
    "orgId" text NOT NULL,
    year integer NOT NULL,
    month integer NOT NULL,
    count integer DEFAULT 0 NOT NULL
);


--
-- Name: StockCount; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."StockCount" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "countNumber" text NOT NULL,
    status public."StockCountStatus" DEFAULT 'DRAFT'::public."StockCountStatus" NOT NULL,
    "locationId" text NOT NULL,
    "countedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "submittedAt" timestamp(3) without time zone,
    "approvedAt" timestamp(3) without time zone,
    note text,
    "createdById" text NOT NULL,
    "approvedById" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: StockCountItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."StockCountItem" (
    id text NOT NULL,
    "stockCountId" text NOT NULL,
    "partId" text NOT NULL,
    "systemQty" integer NOT NULL,
    "countedQty" integer NOT NULL,
    "varianceQty" integer NOT NULL,
    note text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: StockLocation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."StockLocation" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "branchId" text,
    name text NOT NULL,
    code text,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: StockTransfer; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."StockTransfer" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "transferNumber" text NOT NULL,
    status public."StockTransferStatus" DEFAULT 'REQUESTED'::public."StockTransferStatus" NOT NULL,
    "fromLocationId" text NOT NULL,
    "toLocationId" text NOT NULL,
    "requestedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "approvedAt" timestamp(3) without time zone,
    "dispatchedAt" timestamp(3) without time zone,
    "receivedAt" timestamp(3) without time zone,
    "cancelledAt" timestamp(3) without time zone,
    note text,
    "createdById" text NOT NULL,
    "approvedById" text,
    "dispatchedById" text,
    "receivedById" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: StockTransferItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."StockTransferItem" (
    id text NOT NULL,
    "transferId" text NOT NULL,
    "partId" text NOT NULL,
    quantity integer NOT NULL,
    "qtyDispatched" integer DEFAULT 0 NOT NULL,
    "qtyReceived" integer DEFAULT 0 NOT NULL,
    note text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: Supplier; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Supplier" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    name text NOT NULL,
    "contactName" text,
    email text,
    phone text,
    address text,
    notes text,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: SupplierBill; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SupplierBill" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "billNumber" text NOT NULL,
    "supplierRef" text,
    status public."SupplierBillStatus" DEFAULT 'POSTED'::public."SupplierBillStatus" NOT NULL,
    "supplierId" text NOT NULL,
    "poId" text,
    "grnId" text,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    subtotal numeric(18,2) NOT NULL,
    "taxAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "totalAmount" numeric(18,2) NOT NULL,
    "paidAmount" numeric(18,2) DEFAULT 0 NOT NULL,
    "issuedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "dueAt" timestamp(3) without time zone,
    notes text,
    "createdById" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: SupplierBillItem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SupplierBillItem" (
    id text NOT NULL,
    "billId" text NOT NULL,
    description text NOT NULL,
    quantity integer NOT NULL,
    "unitCost" numeric(18,2) NOT NULL,
    "lineTotal" numeric(18,2) NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: SupplierPayment; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SupplierPayment" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "billId" text NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    amount numeric(18,2) NOT NULL,
    "feeAmount" numeric(18,2),
    "baseAmountSent" numeric(18,2),
    method public."PaymentMethod" DEFAULT 'CASH'::public."PaymentMethod" NOT NULL,
    reference text,
    "paidAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    note text,
    "createdById" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: SupplierPrice; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SupplierPrice" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "supplierId" text NOT NULL,
    "partId" text,
    sku text,
    description text NOT NULL,
    "unitCost" numeric(18,2) NOT NULL,
    currency text DEFAULT 'UGX'::text NOT NULL,
    "exchangeRateToBase" numeric(12,6),
    "minQuantity" integer,
    "leadTimeDays" integer,
    "validFrom" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "validTo" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: SystemAnnouncement; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SystemAnnouncement" (
    id text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    level text DEFAULT 'INFO'::text NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "startsAt" timestamp(3) without time zone,
    "endsAt" timestamp(3) without time zone,
    "createdById" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: SystemAuditEvent; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SystemAuditEvent" (
    id text NOT NULL,
    "orgId" text,
    "actorUserId" text,
    "entityType" text NOT NULL,
    "entityId" text NOT NULL,
    action text NOT NULL,
    summary text,
    "beforeJson" text,
    "afterJson" text,
    "ipAddress" text,
    "userAgent" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: TaxRate; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."TaxRate" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    name text NOT NULL,
    code text NOT NULL,
    rate numeric(12,6) NOT NULL,
    "isDefault" boolean DEFAULT false NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "appliesToSales" boolean DEFAULT true NOT NULL,
    "appliesToPurchases" boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: TechnicianPayout; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."TechnicianPayout" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "jobId" text NOT NULL,
    amount numeric(18,2) NOT NULL,
    method public."PaymentMethod" DEFAULT 'CASH'::public."PaymentMethod" NOT NULL,
    reference text,
    note text,
    "paidAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "recordedById" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: User; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."User" (
    id text NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    phone text,
    "emailVerified" boolean DEFAULT false NOT NULL,
    image text,
    role public."Role" DEFAULT 'OPS'::public."Role" NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "accessMode" public."UserAccessMode" DEFAULT 'FULL'::public."UserAccessMode" NOT NULL,
    "orgId" text,
    "branchId" text,
    "departmentId" text,
    "techType" public."TechType",
    "employeeId" text,
    specializations text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: UserAccessAudit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."UserAccessAudit" (
    id text NOT NULL,
    "targetUserId" text NOT NULL,
    "actorUserId" text NOT NULL,
    action text NOT NULL,
    detail text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: UserGroup; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."UserGroup" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    name text NOT NULL,
    description text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: UserGroupMember; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."UserGroupMember" (
    id text NOT NULL,
    "groupId" text NOT NULL,
    "userId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: UserGroupPermission; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."UserGroupPermission" (
    id text NOT NULL,
    "groupId" text NOT NULL,
    permission text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: UserInvite; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."UserInvite" (
    id text NOT NULL,
    token text NOT NULL,
    email text NOT NULL,
    role public."Role" DEFAULT 'OPS'::public."Role" NOT NULL,
    "orgId" text NOT NULL,
    "invitedById" text NOT NULL,
    "expiresAt" timestamp(3) without time zone NOT NULL,
    "usedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: UserPermission; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."UserPermission" (
    id text NOT NULL,
    "userId" text NOT NULL,
    permission text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: Verification; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Verification" (
    id text NOT NULL,
    identifier text NOT NULL,
    value text NOT NULL,
    "expiresAt" timestamp(3) without time zone NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: WarrantyClaim; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."WarrantyClaim" (
    id text NOT NULL,
    "orgId" text NOT NULL,
    "originalJobId" text NOT NULL,
    "warrantyJobId" text,
    status text DEFAULT 'OPEN'::text NOT NULL,
    reason text NOT NULL,
    resolution text,
    "openedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "closedAt" timestamp(3) without time zone
);


--
-- Name: _prisma_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public._prisma_migrations (
    id character varying(36) NOT NULL,
    checksum character varying(64) NOT NULL,
    finished_at timestamp with time zone,
    migration_name character varying(255) NOT NULL,
    logs text,
    rolled_back_at timestamp with time zone,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    applied_steps_count integer DEFAULT 0 NOT NULL
);


--
-- Data for Name: Account; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Account" (id, "accountId", "providerId", "userId", "accessToken", "refreshToken", "idToken", "accessTokenExpiresAt", "refreshTokenExpiresAt", scope, password, "createdAt", "updatedAt") FROM stdin;
c8ab4a5db27815eb7f8b271c4	c2fc583a2caf72b9c98439bf1	credential	c2fc583a2caf72b9c98439bf1	\N	\N	\N	\N	\N	\N	b8887241ad9b81b0035588354677f8a0:ea301a274a2d3fbdbd44802d8eadae784fd567cc06decd04fe2bc876be9884e72e0d60546cb8bd418e10f17b0426dd082096a809c00d378f0c4205deda104f88	2026-04-10 00:12:37.178	2026-04-10 00:22:06.652
cf4b977d35ef8fa0e7e4c4658	c49534bf360c86136c6c382b0	credential	c49534bf360c86136c6c382b0	\N	\N	\N	\N	\N	\N	b8887241ad9b81b0035588354677f8a0:ea301a274a2d3fbdbd44802d8eadae784fd567cc06decd04fe2bc876be9884e72e0d60546cb8bd418e10f17b0426dd082096a809c00d378f0c4205deda104f88	2026-04-10 00:15:55.721	2026-04-10 00:22:03.478
c5bc4ea0f855a1da214da0fbd	c5204bfc916eb95e5896b0501	credential	c5204bfc916eb95e5896b0501	\N	\N	\N	\N	\N	\N	b8887241ad9b81b0035588354677f8a0:ea301a274a2d3fbdbd44802d8eadae784fd567cc06decd04fe2bc876be9884e72e0d60546cb8bd418e10f17b0426dd082096a809c00d378f0c4205deda104f88	2026-04-10 00:15:56.844	2026-04-10 00:22:00.407
c9988936cec831dc3fc865d04	c5ca26dc2c7772a13faf75d2b	credential	c5ca26dc2c7772a13faf75d2b	\N	\N	\N	\N	\N	\N	b8887241ad9b81b0035588354677f8a0:ea301a274a2d3fbdbd44802d8eadae784fd567cc06decd04fe2bc876be9884e72e0d60546cb8bd418e10f17b0426dd082096a809c00d378f0c4205deda104f88	2026-04-10 00:15:59.915	2026-04-10 00:22:07.985
c4f740ef0aa58937e4b203dc2	c64ae20131c65b256052364d2	credential	c64ae20131c65b256052364d2	\N	\N	\N	\N	\N	\N	b8887241ad9b81b0035588354677f8a0:ea301a274a2d3fbdbd44802d8eadae784fd567cc06decd04fe2bc876be9884e72e0d60546cb8bd418e10f17b0426dd082096a809c00d378f0c4205deda104f88	2026-04-10 00:21:56.526	2026-04-10 00:21:56.526
cc38356b025b645462ac6c609	ce7d59fb9d48e6b62a4abeafd	credential	ce7d59fb9d48e6b62a4abeafd	\N	\N	\N	\N	\N	\N	b8887241ad9b81b0035588354677f8a0:ea301a274a2d3fbdbd44802d8eadae784fd567cc06decd04fe2bc876be9884e72e0d60546cb8bd418e10f17b0426dd082096a809c00d378f0c4205deda104f88	2026-04-10 00:21:57.845	2026-04-10 00:21:57.845
c9d7db5745222eaf3b68cb23d	c13e3c478ba3b2e65b32c4b63	credential	c13e3c478ba3b2e65b32c4b63	\N	\N	\N	\N	\N	\N	b8887241ad9b81b0035588354677f8a0:ea301a274a2d3fbdbd44802d8eadae784fd567cc06decd04fe2bc876be9884e72e0d60546cb8bd418e10f17b0426dd082096a809c00d378f0c4205deda104f88	2026-04-10 00:21:59.173	2026-04-10 00:21:59.173
cbce7de086f1259f0815e7b44	cd405b7459427b3d334b8b7f4	credential	cd405b7459427b3d334b8b7f4	\N	\N	\N	\N	\N	\N	b8887241ad9b81b0035588354677f8a0:ea301a274a2d3fbdbd44802d8eadae784fd567cc06decd04fe2bc876be9884e72e0d60546cb8bd418e10f17b0426dd082096a809c00d378f0c4205deda104f88	2026-05-26 08:07:09.292	2026-05-26 08:07:09.292
c5ff30d071695c3c22d043dbf	c8e448e0c73bdbce927b2145d	credential	c8e448e0c73bdbce927b2145d	\N	\N	\N	\N	\N	\N	b8887241ad9b81b0035588354677f8a0:ea301a274a2d3fbdbd44802d8eadae784fd567cc06decd04fe2bc876be9884e72e0d60546cb8bd418e10f17b0426dd082096a809c00d378f0c4205deda104f88	2026-06-01 17:44:52.064	2026-08-18 10:53:31.065
cfc81770989263253001371237cbec25	c3a280cd9a6d8ea7e9da57a0764de9a9	credential	c3a280cd9a6d8ea7e9da57a0764de9a9	\N	\N	\N	\N	\N	\N	b8887241ad9b81b0035588354677f8a0:ea301a274a2d3fbdbd44802d8eadae784fd567cc06decd04fe2bc876be9884e72e0d60546cb8bd418e10f17b0426dd082096a809c00d378f0c4205deda104f88	2026-07-02 12:07:31.95	2026-07-02 12:07:31.95
c943188d0e36e427b8efd8ab47ecc78f	c5b257657e754e144a1caef8c94087af	credential	c5b257657e754e144a1caef8c94087af	\N	\N	\N	\N	\N	\N	b8887241ad9b81b0035588354677f8a0:ea301a274a2d3fbdbd44802d8eadae784fd567cc06decd04fe2bc876be9884e72e0d60546cb8bd418e10f17b0426dd082096a809c00d378f0c4205deda104f88	2026-08-08 06:58:23.883	2026-08-08 06:58:23.883
\.


--
-- Data for Name: AiFeedback; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."AiFeedback" (id, "orgId", "userId", feature, question, answer, rating, comment, "createdAt") FROM stdin;
c472847167d18a51ad8286239	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_GUIDE	How do I add inventory items?	Open Inventory, choose Add Part, enter the name, the price and the quantity, then save.	HELPFUL	\N	2026-05-29 10:47:37.248
\.


--
-- Data for Name: AiKnowledgeArticle; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."AiKnowledgeArticle" (id, "orgId", title, module, content, "embeddingJson", "isActive", "createdAt", "updatedAt") FROM stdin;
ai_jobs	\N	Jobs and repair workflow	JOBS	Jobs track repairs from intake to completion. Create jobs from Jobs -> New Job, capture client and device details, then move through RECEIVED, DIAGNOSING, REFERRED, AWAITING_APPROVAL, IN_REPAIR, READY_FOR_PICKUP, COMPLETED, or CLOSED. External technicians must never see client identity or pricing history.	\N	t	2026-05-25 13:45:34	2026-05-25 13:45:34
ai_inventory	\N	Inventory and procurement workflow	INVENTORY	Inventory manages parts, quantities, reorder levels, suppliers, purchase requests, purchase orders, goods received, stock counts, transfers, and stock locations. Use Goods Received for supplier stock arrivals instead of manually changing quantities.	\N	t	2026-05-25 13:45:34	2026-05-25 13:45:34
ai_finance	\N	Finance and documents workflow	FINANCE	Finance covers invoices, receipts, expenses, bank accounts, chart of accounts, journal entries, P&L, balance sheet, cash flow, customer statements, aged receivables, and inventory value. Quotations become invoices; invoices produce receipts and delivery notes when paid or delivered.	\N	t	2026-05-25 13:45:34	2026-05-25 13:45:34
ai_sales	\N	Sales POS and CRM workflow	SALES	Sales CRM tracks leads, campaigns, quotations, visits, and targets. POS handles walk-in sales and cashier shifts. Managers should review open leads, target progress, paid sales, receipts, and campaign follow-up activity.	\N	t	2026-05-25 13:45:34	2026-05-25 13:45:34
ai_ai	\N	AI Guide and AI Insights	AI	The Duuka AI Guide helps staff learn how to use the system. AI Insights and Business Copilot help managers understand aggregate operational risks such as stuck repairs, low stock, overdue invoices, supplier payables, expenses, and target progress. AI should not receive client PII or private notes unless explicitly designed and approved.	\N	t	2026-05-25 13:45:34	2026-05-25 13:45:34
ai_security	\N	Roles and security rules	SECURITY	Roles control data access. ADMIN has full workspace access. OPS and FRONT_DESK manage intake and client communication. FINANCE handles billing and reports. Internal technicians update repair work. External technicians only see assigned job device details and safe diagnosis summaries, never client PII or pricing history.	\N	t	2026-05-25 13:45:34	2026-05-25 13:45:34
c200b1a78b3d81f6bfe43e850	\N	Sales, POS, and CRM workflow	SALES	Sales CRM tracks leads, campaigns, quotations, visits, and targets. POS handles walk-in sales and cashier shifts. Managers should review open leads, target progress, paid sales, receipts, and campaign follow-up activity.	[0,0,0,0,0,0,0,0,0,0.492366,0,0,0,0,0,0,0,0,0,0,0.123091,0,0,0,0,0,0.123091,0,0,0,0,0.123091,0.123091,0,0,0,0,0,0,0,0,0,0,0,0,0,0.123091,0,0,0,0,0,0,0,0,0.123091,0,0,0.123091,0,0,0.123091,0,0,0.123091,0,0,0,0,0,0,0,0.123091,0.615457,0,0,0,0.123091,0,0,0,0,0.123091,0.123091,0.246183,0,0.123091,0,0.123091,0,0,0,0.123091,0.123091,0,0,0,0.123091,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0.123091,0,0,0,0.123091,0,0,0,0,0.123091,0,0,0,0,0,0]	t	2026-05-25 15:40:15.175	2026-05-25 15:40:15.175
\.


--
-- Data for Name: AiOrgSettings; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."AiOrgSettings" ("orgId", "aiEnabled", "guideEnabled", "insightsEnabled", "allowOrgKnowledge", "allowPromptLogging", model, "updatedAt") FROM stdin;
org_eis_01	t	t	t	t	t	\N	2026-05-25 15:40:14.565
\.


--
-- Data for Name: AiPromptLog; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."AiPromptLog" (id, "orgId", "userId", feature, "promptVersion", model, "questionRedacted", "contextSummary", mode, "createdAt") FROM stdin;
c762b94aa2a62070e0f3231f2	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_GUIDE	duuka-ai-2026-05-25-v2	gemini-1.5-flash	How do I add an inventory item?	Relevant Duuka ProMax knowledge base articles:\n\n1. Roles and security rules [SECURITY]\nRoles control data access. ADMIN has full workspace access. OPS and FRONT_DESK manage intake and client communication. FINANCE handles billing and reports. Internal technicians update repair work. External technicians only see assigned job device details and safe diagnosis summaries, never client PII or pricing history.\n\n2. Jobs and repair workflow [JOBS]\nJobs track repairs from intake to completion. Create jobs from Jobs -> New Job, capture client and device details, then move through RECEIVED, DIAGNOSING, REFERRED, AWAITING_APPROVAL, IN_REPAIR, READY_FOR_PICKUP, COMPLETED, or CLOSED. External technicians must never see client identity or pricing history.\n\n3. Sales, POS, and CRM workflow [SALES]\nSales CRM tracks leads, campaigns, quotations, visits, and targets. POS handles walk-in sales and cashier shifts. Managers should review open leads, target progress, paid sales, receipts, and campaign follow-up activity.\n\n4. Sales POS and CRM workflow [SALES]\nSales CRM tracks leads, campaigns, quotations, visits, and targets. POS handles walk-in sales and cashier shifts. Managers should review open leads, target progress, paid sales, receipts, and campaign follow-up activity.	gemini	2026-05-25 15:40:16.055
c2208603d995d24f4764dc3fc	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_GUIDE	duuka-ai-2026-05-25-v2	gemini-1.5-flash	Repair job number: EIS/2026/0000\nDevice: Example laptop (WINDOWS_PC)\nReported issue: Not charging	Relevant Duuka ProMax knowledge base articles:\n\n1. Jobs and repair workflow [JOBS]\nJobs track repairs from intake to completion. Create jobs from Jobs -> New Job, capture client and device details, then move through RECEIVED, DIAGNOSING, REFERRED, AWAITING_APPROVAL, IN_REPAIR, READY_FOR_PICKUP, COMPLETED, or CLOSED. External technicians must never see client identity or pricing history.\n\n2. Roles and security rules [SECURITY]\nRoles control data access. ADMIN has full workspace access. OPS and FRONT_DESK manage intake and client communication. FINANCE handles billing and reports. Internal technicians update repair work. External technicians only see assigned job device details and safe diagnosis summaries, never client PII or pricing history.\n\n3. Inventory and procurement workflow [INVENTORY]\nInventory manages parts, quantities, reorder levels, suppliers, purchase requests, purchase orders, goods received, stock counts, transfers, and stock locations. Use Goods Received for supplier stock arrivals instead of manually changing quantities.\n\n4. AI Guide and AI Insights [AI]\nThe Duuka AI Guide helps staff learn how to use the system. AI Insights and Business Copilot help managers understand aggregate operational risks such as stuck repairs, low stock, overdue invoices, supplier payables, expenses, and target progress. AI should not receive client PII or private notes unless explicitly designed and approved.	gemini	2026-05-25 15:40:54.755
ccef58e32235fc0734e5fc514	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_GUIDE	duuka-ai-2026-05-25-v2	gemini-1.5-flash	How do I add an inventory item?		gemini	2026-06-05 14:07:57.721
c16879e0317de64bf6d6f2330	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_GUIDE	duuka-ai-2026-05-25-v2	gemini-1.5-flash	What should I focus on today?	Relevant Duuka ProMax knowledge base articles:\n\n1. Jobs and repair workflow [JOBS]\nJobs track repairs from intake to completion. Create jobs from Jobs -> New Job, capture client and device details, then move through RECEIVED, DIAGNOSING, REFERRED, AWAITING_APPROVAL, IN_REPAIR, READY_FOR_PICKUP, COMPLETED, or CLOSED. External technicians must never see client identity or pricing history.\n\n2. Roles and security rules [SECURITY]\nRoles control data access. ADMIN has full workspace access. OPS and FRONT_DESK manage intake and client communication. FINANCE handles billing and reports. Internal technicians update repair work. External technicians only see assigned job device details and safe diagnosis summaries, never client PII or pricing history.\n\n3. AI Guide and AI Insights [AI]\nThe Duuka AI Guide helps staff learn how to use the system. AI Insights and Business Copilot help managers understand aggregate operational risks such as stuck repairs, low stock, overdue invoices, supplier payables, expenses, and target progress. AI should not receive client PII or private notes unless explicitly designed and approved.\n\n4. Finance and documents workflow [FINANCE]\nFinance covers invoices, receipts, expenses, bank accounts, chart of accounts, journal entries, P&L, balance sheet, cash flow, customer statements, aged receivables, and inventory value. Quotations become invoices; invoices produce receipts and delivery notes when paid or delivered.	gemini	2026-06-05 14:08:27.285
ce071c6ad9f721dcbff30c2ba	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_GUIDE	duuka-ai-2026-05-25-v2	gemini-1.5-flash	How do I create a new job?		gemini	2026-06-05 15:06:19.471
cecd58d47c6cd1efc0736cedb	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_GUIDE	duuka-ai-2026-05-25-v2	gemini-1.5-flash	How do I create a new job?	Relevant Duuka ProMax knowledge base articles:\n\n1. AI Guide and AI Insights [AI]\nThe Duuka AI Guide helps staff learn how to use the system. AI Insights and Business Copilot help managers understand aggregate operational risks such as stuck repairs, low stock, overdue invoices, supplier payables, expenses, and target progress. AI should not receive client PII or private notes unless explicitly designed and approved.\n\n2. Finance and documents workflow [FINANCE]\nFinance covers invoices, receipts, expenses, bank accounts, chart of accounts, journal entries, P&L, balance sheet, cash flow, customer statements, aged receivables, and inventory value. Quotations become invoices; invoices produce receipts and delivery notes when paid or delivered.\n\n3. Roles and security rules [SECURITY]\nRoles control data access. ADMIN has full workspace access. OPS and FRONT_DESK manage intake and client communication. FINANCE handles billing and reports. Internal technicians update repair work. External technicians only see assigned job device details and safe diagnosis summaries, never client PII or pricing history.\n\n4. Jobs and repair workflow [JOBS]\nJobs track repairs from intake to completion. Create jobs from Jobs -> New Job, capture client and device details, then move through RECEIVED, DIAGNOSING, REFERRED, AWAITING_APPROVAL, IN_REPAIR, READY_FOR_PICKUP, COMPLETED, or CLOSED. External technicians must never see client identity or pricing history.	gemini	2026-06-06 09:01:40.23
c7b87682a81f4e065284cfd44	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_GUIDE	duuka-ai-2026-05-25-v2	gemini-1.5-flash	How do I issue an invoice?	Relevant Duuka ProMax knowledge base articles:\n\n1. Inventory and procurement workflow [INVENTORY]\nInventory manages parts, quantities, reorder levels, suppliers, purchase requests, purchase orders, goods received, stock counts, transfers, and stock locations. Use Goods Received for supplier stock arrivals instead of manually changing quantities.\n\n2. Finance and documents workflow [FINANCE]\nFinance covers invoices, receipts, expenses, bank accounts, chart of accounts, journal entries, P&L, balance sheet, cash flow, customer statements, aged receivables, and inventory value. Quotations become invoices; invoices produce receipts and delivery notes when paid or delivered.\n\n3. AI Guide and AI Insights [AI]\nThe Duuka AI Guide helps staff learn how to use the system. AI Insights and Business Copilot help managers understand aggregate operational risks such as stuck repairs, low stock, overdue invoices, supplier payables, expenses, and target progress. AI should not receive client PII or private notes unless explicitly designed and approved.\n\n4. Roles and security rules [SECURITY]\nRoles control data access. ADMIN has full workspace access. OPS and FRONT_DESK manage intake and client communication. FINANCE handles billing and reports. Internal technicians update repair work. External technicians only see assigned job device details and safe diagnosis summaries, never client PII or pricing history.	gemini	2026-06-07 08:37:58.406
c03f4d55ad8e999a0d8ab89c2	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_GUIDE	duuka-ai-2026-05-25-v2	gemini-1.5-flash	How do I add an inventory item?	Relevant Duuka ProMax knowledge base articles:\n\n1. Jobs and repair workflow [JOBS]\nJobs track repairs from intake to completion. Create jobs from Jobs -> New Job, capture client and device details, then move through RECEIVED, DIAGNOSING, REFERRED, AWAITING_APPROVAL, IN_REPAIR, READY_FOR_PICKUP, COMPLETED, or CLOSED. External technicians must never see client identity or pricing history.\n\n2. Roles and security rules [SECURITY]\nRoles control data access. ADMIN has full workspace access. OPS and FRONT_DESK manage intake and client communication. FINANCE handles billing and reports. Internal technicians update repair work. External technicians only see assigned job device details and safe diagnosis summaries, never client PII or pricing history.\n\n3. AI Guide and AI Insights [AI]\nThe Duuka AI Guide helps staff learn how to use the system. AI Insights and Business Copilot help managers understand aggregate operational risks such as stuck repairs, low stock, overdue invoices, supplier payables, expenses, and target progress. AI should not receive client PII or private notes unless explicitly designed and approved.\n\n4. Finance and documents workflow [FINANCE]\nFinance covers invoices, receipts, expenses, bank accounts, chart of accounts, journal entries, P&L, balance sheet, cash flow, customer statements, aged receivables, and inventory value. Quotations become invoices; invoices produce receipts and delivery notes when paid or delivered.	gemini	2026-06-07 19:10:18.898
cc8236b710083dd8c52d2cd35	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_GUIDE	duuka-ai-2026-05-25-v2	gemini-1.5-flash	Repair job number: EIS/2026/0000\nDevice: Example laptop (WINDOWS_PC)\nReported issue: Not charging	Relevant Duuka ProMax knowledge base articles:\n\n1. Inventory and procurement workflow [INVENTORY]\nInventory manages parts, quantities, reorder levels, suppliers, purchase requests, purchase orders, goods received, stock counts, transfers, and stock locations. Use Goods Received for supplier stock arrivals instead of manually changing quantities.\n\n2. Finance and documents workflow [FINANCE]\nFinance covers invoices, receipts, expenses, bank accounts, chart of accounts, journal entries, P&L, balance sheet, cash flow, customer statements, aged receivables, and inventory value. Quotations become invoices; invoices produce receipts and delivery notes when paid or delivered.\n\n3. AI Guide and AI Insights [AI]\nThe Duuka AI Guide helps staff learn how to use the system. AI Insights and Business Copilot help managers understand aggregate operational risks such as stuck repairs, low stock, overdue invoices, supplier payables, expenses, and target progress. AI should not receive client PII or private notes unless explicitly designed and approved.\n\n4. Roles and security rules [SECURITY]\nRoles control data access. ADMIN has full workspace access. OPS and FRONT_DESK manage intake and client communication. FINANCE handles billing and reports. Internal technicians update repair work. External technicians only see assigned job device details and safe diagnosis summaries, never client PII or pricing history.	gemini	2026-08-01 23:30:18.627
c6c6459426bb50003f0af4c82	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	What should I focus on today?	\N	anthropic	2026-08-05 15:22:24.913
cf48d7afbfbaf2a33d5cc82da	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	How do I create a new job?	\N	anthropic	2026-08-05 15:36:10.397
c730fe0d13d9d824ac7553e4e	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	How do I issue an invoice?	\N	anthropic	2026-08-05 15:43:13.424
c268509eb7a16b50925835f2c	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	What should I focus on today?	\N	anthropic	2026-08-05 16:01:02.237
cf9244564ce2b02fa0cf47a19	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	How do I create a new job?	\N	anthropic	2026-08-06 07:46:45.501
c26efd0963a767389530197e1	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	How do I issue an invoice?	\N	anthropic	2026-08-25 00:39:39.114
c4cbed440446878dcd1215b00	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	How do I issue an invoice?	\N	anthropic	2026-08-27 13:06:04.246
c2066d743dbcf934e52d2e587	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	What should I focus on today?	\N	anthropic	2026-08-27 13:07:06.407
c83ead52350e0ba7a935c6e9d	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_BUSINESS_COPILOT	duuka-ai-2026-05-25-v2	gemini-1.5-flash	What should I focus on today?		gemini	2026-08-30 10:02:01.063
c7ef522553531893ee063fb23	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_BUSINESS_COPILOT	duuka-ai-2026-05-25-v2	gemini-1.5-flash	How do I issue an invoice?	Relevant Duuka ProMax knowledge base articles:\n\n1. Roles and security rules [SECURITY]\nRoles control data access. ADMIN has full workspace access. OPS and FRONT_DESK manage intake and client communication. FINANCE handles billing and reports. Internal technicians update repair work. External technicians only see assigned job device details and safe diagnosis summaries, never client PII or pricing history.\n\n2. Jobs and repair workflow [JOBS]\nJobs track repairs from intake to completion. Create jobs from Jobs -> New Job, capture client and device details, then move through RECEIVED, DIAGNOSING, REFERRED, AWAITING_APPROVAL, IN_REPAIR, READY_FOR_PICKUP, COMPLETED, or CLOSED. External technicians must never see client identity or pricing history.\n\n3. AI Guide and AI Insights [AI]\nThe Duuka AI Guide helps staff learn how to use the system. AI Insights and Business Copilot help managers understand aggregate operational risks such as stuck repairs, low stock, overdue invoices, supplier payables, expenses, and target progress. AI should not receive client PII or private notes unless explicitly designed and approved.\n\n4. Sales, POS, and CRM workflow [SALES]\nSales CRM tracks leads, campaigns, quotations, visits, and targets. POS handles walk-in sales and cashier shifts. Managers should review open leads, target progress, paid sales, receipts, and campaign follow-up activity.	gemini	2026-08-30 10:02:37.536
c266e50c28662b12acedec615	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_BUSINESS_COPILOT	duuka-ai-2026-05-25-v2	gemini-1.5-flash	How do I issue an invoice?		gemini	2026-08-31 06:47:02.411
c4597b1c8d922e9809a8a5269	org_eis_01	c2fc583a2caf72b9c98439bf1	AI_BUSINESS_COPILOT	duuka-ai-2026-05-25-v2	claude-haiku-4-5	How do I issue an invoice?	Relevant Duuka ProMax knowledge base articles:\n\n1. AI Guide and AI Insights [AI]\nThe Duuka AI Guide helps staff learn how to use the system. AI Insights and Business Copilot help managers understand aggregate operational risks such as stuck repairs, low stock, overdue invoices, supplier payables, expenses, and target progress. AI should not receive client PII or private notes unless explicitly designed and approved.\n\n2. Sales, POS, and CRM workflow [SALES]\nSales CRM tracks leads, campaigns, quotations, visits, and targets. POS handles walk-in sales and cashier shifts. Managers should review open leads, target progress, paid sales, receipts, and campaign follow-up activity.\n\n3. Sales POS and CRM workflow [SALES]\nSales CRM tracks leads, campaigns, quotations, visits, and targets. POS handles walk-in sales and cashier shifts. Managers should review open leads, target progress, paid sales, receipts, and campaign follow-up activity.	anthropic	2026-09-02 09:05:34.406
c2d71b1ef2b5faf3cfb12da1c	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	What should I focus on today?	\N	anthropic	2026-09-03 04:47:07.878
c6792745bf50963e0c88026d3	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	How do I create a new job?	\N	anthropic	2026-08-13 13:22:38.17
cbae27aedca582690aa16a5eb	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	How do I add an inventory item?	\N	anthropic	2026-08-18 13:14:51.188
c47b5639c2b3c12d9d43d203a	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	Repair job number: EIS/2026/0000\nDevice: Example laptop (WINDOWS_PC)\nReported issue: Not charging	\N	anthropic	2026-08-05 15:28:32.947
c1a690402f0ef1e745b010862	org_eis_01	c2fc583a2caf72b9c98439bf1	ASSESSMENT	duuka-ai-2026-05-25-v2	claude-sonnet-5	How do I create a new job?	\N	anthropic	2026-08-18 13:22:57.278
\.


--
-- Data for Name: AuditLog; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."AuditLog" (id, "jobId", "userId", action, detail, "orgId", "createdAt") FROM stdin;
\.


--
-- Data for Name: BankAccount; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."BankAccount" (id, "orgId", name, "accountNumber", "bankName", currency, "openingBalance", "currentBalance", "isActive", "createdAt", "updatedAt", "ledgerCode") FROM stdin;
\.


--
-- Data for Name: BankTransaction; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."BankTransaction" (id, "bankAccountId", "orgId", date, description, amount, currency, "exchangeRateToBase", type, reference, "reconciledAt", "createdAt") FROM stdin;
\.


--
-- Data for Name: BillingEvent; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."BillingEvent" (id, "orgId", event, amount, currency, status, "flwTxId", "txRef", plan, "createdAt") FROM stdin;
\.


--
-- Data for Name: Branch; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Branch" (id, "orgId", name, address, phone, "isDefault", "isActive", "createdAt", "updatedAt") FROM stdin;
branch_eis_main	org_eis_01	Eagle Info Solutions	Plot 1, Example Road, Kampala	+256700000001	t	t	2026-05-25 11:10:00	2026-05-25 11:10:00
\.


--
-- Data for Name: Campaign; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Campaign" (id, "orgId", name, type, status, subject, body, "scheduledAt", "startedAt", "completedAt", "createdById", "createdAt", "updatedAt") FROM stdin;
cf55cd09b0980eb0b535454e4	org_eis_01	Example laptop offer	WHATSAPP	ACTIVE	\N	Refurbished laptops at a good price this week.\n\nReply YES to see what is in stock.	\N	2026-05-21 11:10:05.026	2026-05-21 11:28:02.823	c2fc583a2caf72b9c98439bf1	2026-05-21 11:09:01.062	2026-05-21 11:28:12.106
\.


--
-- Data for Name: CampaignContact; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."CampaignContact" (id, "campaignId", "orgId", "leadId", "clientId", status, "sentAt", "openedAt", "repliedAt", "createdAt") FROM stdin;
ce0745d47ea92f7a5235f71f0	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c28da01329ba212472103b99d	SENT	2026-05-21 11:14:15.829	\N	\N	2026-05-21 11:09:15.604
cf90a280d44e2c5e25a575d94	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c990b81d65825ddbeb2f83cc1	SENT	2026-05-21 11:14:55.527	\N	\N	2026-05-21 11:09:15.871
cb645d2e85367d12d83bdc0d7	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c29d8730fcdcaf306d325f26b	SENT	2026-05-21 19:13:20.031	\N	\N	2026-05-21 11:09:16.129
c28d0ef458886960f7f55400b	cf55cd09b0980eb0b535454e4	org_eis_01	\N	ce241b88b6f2412c386929b4c	SENT	2026-05-21 19:13:20.971	\N	\N	2026-05-21 11:09:16.388
ce2f8259db6c8f0423caff900	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c9174907d5308655b11c8335d	SENT	2026-05-21 11:15:10.783	\N	\N	2026-05-21 11:09:16.639
c80476839028559d10c79ad40	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c76ce8e9d6fd58f1993eeabf8	SENT	2026-05-21 19:13:21.852	\N	\N	2026-05-21 11:09:16.892
c037fee463e5053e440bea37b	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c2530da55633b84c7b190d65c	SENT	2026-05-21 19:13:22.568	\N	\N	2026-05-21 11:09:17.169
c72864f10a04a4d24d8205050	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c069990a8b2064dc890482c14	SENT	2026-05-21 19:13:23.343	\N	\N	2026-05-21 11:09:17.426
c7a2fc6786ee92d275cab3e62	cf55cd09b0980eb0b535454e4	org_eis_01	\N	cfd4af66199684af8c2c17aa8	SENT	2026-05-21 19:13:23.997	\N	\N	2026-05-21 11:09:17.68
c991836bb6dd295efb66385bd	cf55cd09b0980eb0b535454e4	org_eis_01	\N	ccd76a4160c2ba0ff689af640	SENT	2026-05-21 11:15:41.869	\N	\N	2026-05-21 11:09:17.942
c1a703686cb4ba9e3c53bd4b8	cf55cd09b0980eb0b535454e4	org_eis_01	\N	caa380a9f2fa509cb20443810	SENT	2026-05-21 19:13:24.873	\N	\N	2026-05-21 11:09:18.202
c2c8d36e3a97bfb231e9b68bd	cf55cd09b0980eb0b535454e4	org_eis_01	\N	cb39af01c9a8134761d786599	SENT	2026-05-21 19:13:25.543	\N	\N	2026-05-21 11:09:18.462
c1ae63e962da1559fe9d1c478	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c9a32ff74ad0353ddc800deb7	SENT	2026-05-21 19:13:26.177	\N	\N	2026-05-21 11:09:18.745
cebd867916ed6c79e99301abc	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c341a4a900a2748b5b704c0da	SENT	2026-05-21 19:13:27.465	\N	\N	2026-05-21 11:09:19.294
c84a87020cadad88ede3356f6	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c492d2d318f956d631602f33c	SENT	2026-05-21 19:13:28.136	\N	\N	2026-05-21 11:09:19.55
c3d49bbff9423484867aaa61a	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c59022521c86e7a678368848c	SENT	2026-05-21 19:13:29.035	\N	\N	2026-05-21 11:09:19.806
cfd94c79d4ae0f966a56f0203	cf55cd09b0980eb0b535454e4	org_eis_01	\N	ceff9a55f2192a3e2e1955d15	SENT	2026-05-21 19:13:29.61	\N	\N	2026-05-21 11:09:20.062
c4bee296ad21a1b0e00297ee5	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c6dc383f7aa2d3d9b24061060	SENT	2026-05-21 19:13:30.143	\N	\N	2026-05-21 11:09:20.315
c6d2f3fb9cef47de051ba752e	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c3c73442d468b980a5b12c263	SENT	2026-05-21 19:13:30.84	\N	\N	2026-05-21 11:09:20.571
c3c59d044d7bb7a2f9c96fc06	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c62d84e1fef84e171ee677f3d	SENT	2026-05-21 19:13:31.625	\N	\N	2026-05-21 11:09:20.833
c6380f9a06432fd751001f957	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c230c2eac444a57fb131025ac	SENT	2026-05-21 19:13:32.299	\N	\N	2026-05-21 11:09:21.09
c870e73380d4c8a433fa72bc5	cf55cd09b0980eb0b535454e4	org_eis_01	\N	cf2e593be8d486d4b7383a321	SENT	2026-05-21 19:13:33.046	\N	\N	2026-05-21 11:09:21.346
c6664eb5f9535d4eb0688b802	cf55cd09b0980eb0b535454e4	org_eis_01	\N	cec8dbeea62ab017e7237b219	SENT	2026-05-21 19:13:33.781	\N	\N	2026-05-21 11:09:21.639
cb3e06e1e57dd684904fd6a54	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c1c06dd1711fd9c7899cbd917	SENT	2026-05-21 19:13:34.686	\N	\N	2026-05-21 11:09:21.893
c4fc242741833b6069ca191d9	cf55cd09b0980eb0b535454e4	org_eis_01	\N	ca4ec69aa8db1264abf655897	SENT	2026-05-21 19:13:35.246	\N	\N	2026-05-21 11:09:22.146
c57559a969ebffa0ccade9794	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c4df6b05d3faae064b08e0a15	SENT	2026-05-21 19:13:36.201	\N	\N	2026-05-21 11:09:22.398
c66ef2c0d32b42f301af07307	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c34e67bcbb29ce3d1b96df183	SENT	2026-05-21 19:13:36.856	\N	\N	2026-05-21 11:09:22.651
ce5e43e19c7e571daed2add3b	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c194dcfc26a2779f9c38fbf12	SENT	2026-05-21 19:13:37.546	\N	\N	2026-05-21 11:09:22.907
c2485e225b1e12586b237f015	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c570aeafd4bfd51d245a55d96	SENT	2026-05-21 19:13:38.502	\N	\N	2026-05-21 11:09:23.163
c84aa1936799e18822a4ccb1d	cf55cd09b0980eb0b535454e4	org_eis_01	\N	cd9a749766011fa9512c3e83e	SENT	2026-05-21 11:27:34.305	\N	\N	2026-05-21 11:09:23.414
c4960d48f3031b3a733507d1f	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c70b50c96a0aec4d097e869e7	SENT	2026-05-21 11:27:44.502	\N	\N	2026-05-21 11:09:23.673
c77357dd5d1edd09b1ccdf80b	cf55cd09b0980eb0b535454e4	org_eis_01	\N	cedf12c4efee30a4fdd530b9d	SENT	2026-05-21 19:13:38.986	\N	\N	2026-05-21 11:09:23.928
cc9964a64793442bd4019fea0	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c0ccbd330d03fadbde7a6b711	SENT	2026-05-21 19:13:39.655	\N	\N	2026-05-21 11:09:24.181
c696e3f42c85c891a95333ff7	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c5caf6268a1326983baa97dfc	SENT	2026-05-21 19:13:40.433	\N	\N	2026-05-21 11:09:24.436
c01650723e4d71f63d0b8b7c6	cf55cd09b0980eb0b535454e4	org_eis_01	\N	ca332397556dfab99b2b1e120	SENT	2026-05-21 19:13:41.183	\N	\N	2026-05-21 11:09:24.693
cb4dbaea423400d3ef4201793	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c46d06e5c0850ac15b62702b4	SENT	2026-05-21 19:13:42.023	\N	\N	2026-05-21 11:09:24.949
c37c503ac253caf9a3f1ab776	cf55cd09b0980eb0b535454e4	org_eis_01	\N	ce2dbdbe4a956233e5b56d41e	SENT	2026-05-21 11:14:03.886	\N	\N	2026-05-21 11:09:25.201
c4510a61c17e6012ca4daee25	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c2f12d47c958388e044123458	SENT	2026-05-21 19:13:42.733	\N	\N	2026-05-21 11:09:25.455
c8215c9923a42d94966f50ba4	cf55cd09b0980eb0b535454e4	org_eis_01	\N	ce3fd2c8e53821a8b48f02508	SENT	2026-05-21 19:13:43.444	\N	\N	2026-05-21 11:09:25.744
ce11d720a654301e64c28257e	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c38f4c5765b0eb8d7ea354dc8	SENT	2026-05-21 19:13:44.085	\N	\N	2026-05-21 11:09:26.119
c9e7784519008ca0e07a87e29	cf55cd09b0980eb0b535454e4	org_eis_01	\N	cd7c5fa577dd14348ee474a6a	SENT	2026-08-29 13:48:55.814	\N	\N	2026-05-21 11:09:26.498
cbc42d81da8e8677e08b074b8	cf55cd09b0980eb0b535454e4	org_eis_01	\N	cfde142d7325237e8fe128785	SENT	2026-05-21 19:13:46.249	\N	\N	2026-05-21 11:09:27.259
c5a92302a67b84b6eee3dc5a9	cf55cd09b0980eb0b535454e4	org_eis_01	\N	c1a5923bc189deb4083a9d52e	SENT	2026-05-21 19:13:46.798	\N	\N	2026-05-21 11:09:27.888
\.


--
-- Data for Name: CashierShift; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."CashierShift" (id, "orgId", "branchId", "posSessionId", "cashierId", status, "shiftPin", "openingCash", "closingCash", "openedAt", "closedAt", notes) FROM stdin;
cadc0a055c0aab86dbf97c6dd	org_eis_01	\N	\N	c2fc583a2caf72b9c98439bf1	OPEN	\N	0.00	\N	2026-06-07 07:42:53.726	\N	\N
c7c7b326950a38231b828d933	org_eis_01	\N	\N	c5204bfc916eb95e5896b0501	OPEN	\N	0.00	\N	2026-07-07 13:56:16.756	\N	\N
\.


--
-- Data for Name: ChartOfAccount; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ChartOfAccount" (id, "orgId", code, name, type, "parentId", description, "isSystem", "isActive", "createdAt", "updatedAt") FROM stdin;
ced79dcfe28ba911cb16f7a3a	org_eis_01	1000	Cash & Bank	ASSET	\N	\N	t	t	2026-08-06 11:14:46.673	2026-08-06 11:14:46.673
ce24b24fb752a0ae8b74326d4	org_eis_01	2100	VAT Payable	LIABILITY	\N	\N	t	t	2026-08-06 11:14:46.742	2026-08-06 11:14:46.742
c64f18645b2950781583fd3bb	org_eis_01	3000	Owner's Equity	EQUITY	\N	\N	t	t	2026-08-06 11:14:46.81	2026-08-06 11:14:46.81
cc2c896434b96498fd6aa89ba	org_eis_01	4000	Sales Revenue	REVENUE	\N	\N	t	t	2026-08-06 11:14:46.875	2026-08-06 11:14:46.875
cb99391130d2f8202d337958d	org_eis_01	5000	Cost of Sales	EXPENSE	\N	\N	t	t	2026-08-06 11:14:46.939	2026-08-06 11:14:46.939
c8c0e459c2f62b136ff799f18	org_eis_01	6000	Operating Expenses	EXPENSE	\N	\N	t	t	2026-08-06 11:14:47.004	2026-08-06 11:14:47.004
c0ea9ce4823506a4d8fe74bd8	org_eis_01	6100	Bank & Transfer Charges	EXPENSE	\N	\N	t	t	2026-08-30 07:18:50.884	2026-08-30 07:18:50.884
\.


--
-- Data for Name: Client; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Client" (id, "fullName", phone, email, organization, address, notes, "orgId", "createdAt", "updatedAt") FROM stdin;
c62d84e1fef84e171ee677f3d	Client 3715D9	+256700000002	client-1@example.test	Example Hotel 1	\N	\N	org_eis_01	2026-04-27 08:39:03.016	2026-04-27 08:39:03.016
c28da01329ba212472103b99d	Client BD1EB9	+256700000003	client-2@example.test	\N	\N	\N	org_eis_01	2026-04-10 11:40:09.103	2026-07-15 08:24:06.578
c990b81d65825ddbeb2f83cc1	Client 5E7F62	+256700000004	\N	Example Traders 3	\N	\N	org_eis_01	2026-04-10 11:50:29.153	2026-04-10 11:50:29.153
c29d8730fcdcaf306d325f26b	Client 0A380E	+256700000005	\N	\N	\N	\N	org_eis_01	2026-04-10 11:54:53.695	2026-04-10 11:54:53.695
c9174907d5308655b11c8335d	Client 4ECDFF	+256700000006	\N	\N	\N	\N	org_eis_01	2026-04-10 12:03:49.617	2026-04-10 12:03:49.617
c76ce8e9d6fd58f1993eeabf8	Client D1F54C	+256700000007	\N	\N	\N	\N	org_eis_01	2026-04-10 15:17:08.033	2026-04-10 15:17:08.033
c2530da55633b84c7b190d65c	Client D58469	+256700000008	\N	Example Traders 7	\N	\N	org_eis_01	2026-04-11 05:14:05.997	2026-07-07 15:40:08.43
c069990a8b2064dc890482c14	Client B35065	+256700000009	\N	\N	\N	\N	org_eis_01	2026-04-12 05:51:41.401	2026-04-12 05:51:41.401
cfd4af66199684af8c2c17aa8	Client F79711	+256700000010	client-9@example.test	\N	\N	\N	org_eis_01	2026-04-12 09:29:31.472	2026-04-12 09:29:31.472
ccd76a4160c2ba0ff689af640	Client 6E625D	+256700000011	client-10@example.test	\N	\N	\N	org_eis_01	2026-04-13 05:03:03.808	2026-04-13 05:03:03.808
caa380a9f2fa509cb20443810	Client 8FDF43	+256700000012	client-11@example.test	\N	\N	\N	org_eis_01	2026-04-13 05:03:17.877	2026-04-13 05:03:17.877
cb39af01c9a8134761d786599	Client B4CF72	+256700000013	client-12@example.test	\N	\N	\N	org_eis_01	2026-04-13 12:18:18.509	2026-04-13 12:18:18.509
c9a32ff74ad0353ddc800deb7	Client DAE3DA	+256700000014	client-13@example.test	\N	\N	\N	org_eis_01	2026-04-14 11:26:39.63	2026-05-10 09:35:22.715
c341a4a900a2748b5b704c0da	Client 0E261E	+256700000015	\N	\N	\N	\N	org_eis_01	2026-04-15 14:33:41.448	2026-04-28 21:16:10.834
c492d2d318f956d631602f33c	Client 0DDF05	+256700000016	\N	\N	\N	\N	org_eis_01	2026-04-16 17:38:26.73	2026-04-16 17:38:26.73
c59022521c86e7a678368848c	Client 6C6F25	+256700000017	client-16@example.test	Example Traders 16	\N	\N	org_eis_01	2026-04-18 22:21:00.306	2026-04-18 22:21:00.306
ceff9a55f2192a3e2e1955d15	Client 5D8485	+256700000018	\N	\N	\N	\N	org_eis_01	2026-04-18 22:30:03.756	2026-04-18 22:30:03.756
c6dc383f7aa2d3d9b24061060	Client BFA5BE	+256700000019	\N	Example School 18	\N	\N	org_eis_01	2026-04-24 16:39:06.98	2026-04-28 14:58:38.454
c3c73442d468b980a5b12c263	Client 8F51A8	+256700000020	client-19@example.test	\N	\N	\N	org_eis_01	2026-04-26 20:17:11.895	2026-04-26 20:17:11.895
c230c2eac444a57fb131025ac	Client E6D37D	+256700000021	\N	\N	\N	\N	org_eis_01	2026-04-27 09:49:58.429	2026-04-27 09:49:58.429
cf2e593be8d486d4b7383a321	Client A643C0	+256700000022	client-21@example.test	\N	\N	\N	org_eis_01	2026-04-27 12:05:34.447	2026-04-27 12:05:34.447
cec8dbeea62ab017e7237b219	Client 8C74B7	+256700000023	\N	\N	\N	\N	org_eis_01	2026-04-28 12:39:00.495	2026-04-28 12:39:00.495
c1c06dd1711fd9c7899cbd917	Client ED3197	+256700000024	\N	\N	\N	\N	org_eis_01	2026-04-28 12:43:14.636	2026-04-28 12:43:14.636
ca4ec69aa8db1264abf655897	Client 0ECC2D	+256700000025	\N	\N	\N	\N	org_eis_01	2026-04-28 12:46:06.392	2026-04-28 12:46:06.392
c98fd75dd3d2ff2fcdab83cc5	Client DD7752	+256700000026	\N	\N	\N	\N	org_eis_01	2026-06-24 10:53:18.715	2026-06-24 10:53:18.715
c2f6c0194da479d9e0520fa41	Client 596F39	+256700000027	\N	\N	\N	\N	org_eis_01	2026-06-27 15:54:55.477	2026-06-27 15:54:55.477
c3070145d083894b2a91968f1	Client 91D441	+256700000028	\N	\N	\N	\N	org_eis_01	2026-07-03 15:03:49.235	2026-07-03 15:03:49.235
c4df6b05d3faae064b08e0a15	Client 073642	+256700000029	\N	\N	\N	\N	org_eis_01	2026-05-01 10:44:08.521	2026-05-01 10:44:08.521
c34e67bcbb29ce3d1b96df183	Client DD607D	+256700000030	\N	\N	\N	\N	org_eis_01	2026-05-01 14:11:04.52	2026-05-01 14:11:04.52
c194dcfc26a2779f9c38fbf12	Client 94830E	+256700000031	client-30@example.test	\N	\N	\N	org_eis_01	2026-05-03 17:33:25.487	2026-05-03 17:33:25.487
c570aeafd4bfd51d245a55d96	Client C3CB54	+256700000032	client-31@example.test	\N	\N	\N	org_eis_01	2026-05-04 10:32:27.864	2026-05-04 10:35:08.091
cd9a749766011fa9512c3e83e	Client BD65E3	+256700000033	\N	Example Clinic 32	\N	\N	org_eis_01	2026-05-04 14:02:16.735	2026-05-04 14:02:16.735
c70b50c96a0aec4d097e869e7	Client CB4A88	+256700000034	\N	Example Media 33	\N	\N	org_eis_01	2026-05-04 14:09:25.095	2026-05-04 14:09:25.095
cedf12c4efee30a4fdd530b9d	Client 69CC6B	+256700000035	\N	\N	\N	\N	org_eis_01	2026-05-04 14:13:40.174	2026-05-04 14:13:40.174
c0ccbd330d03fadbde7a6b711	Client 1D8287	+256700000036	\N	\N	\N	\N	org_eis_01	2026-05-04 14:20:56.539	2026-05-04 14:20:56.539
c5caf6268a1326983baa97dfc	Client FAE9F2	+256700000037	\N	\N	\N	\N	org_eis_01	2026-05-06 10:30:52.078	2026-05-07 04:33:55.736
ca332397556dfab99b2b1e120	Client C03D93	+256700000038	\N	\N	\N	\N	org_eis_01	2026-05-06 10:46:46.391	2026-05-06 10:46:46.391
c46d06e5c0850ac15b62702b4	Client B9D4F9	+256700000039	\N	Example Media 38	\N	\N	org_eis_01	2026-05-07 11:11:28.614	2026-05-07 11:11:28.614
ce2dbdbe4a956233e5b56d41e	Client 693B0B	+256700000040	\N	\N	\N	\N	org_eis_01	2026-05-07 14:08:23.219	2026-05-07 14:08:23.219
c2f12d47c958388e044123458	Client 6DD1E7	+256700000041	\N	\N	\N	\N	org_eis_01	2026-05-09 10:18:40.423	2026-05-21 06:51:28.967
ce3fd2c8e53821a8b48f02508	Client 4B15DD	+256700000042	\N	\N	\N	\N	org_eis_01	2026-05-09 10:23:02.732	2026-05-09 10:23:02.732
c38f4c5765b0eb8d7ea354dc8	Client C8762A	+256700000043	\N	Example Media 42	\N	\N	org_eis_01	2026-05-11 09:10:12.546	2026-05-11 09:10:12.546
cd7c5fa577dd14348ee474a6a	Client 00E48A	+256700000044	\N	\N	\N	\N	org_eis_01	2026-05-15 08:01:31.796	2026-05-15 08:01:31.796
c1a5923bc189deb4083a9d52e	Client CE88AB	+256700000045	\N	\N	\N	\N	org_eis_01	2026-05-16 14:29:27.859	2026-05-16 14:29:27.859
c3784725122ae941dfd869774	Client ABAECB	+256700000046	client-45@example.test	\N	\N	\N	org_eis_01	2026-05-24 11:27:27.576	2026-05-24 11:27:27.576
c954462ff204d955e2c93da72	Client 402DAB	+256700000047	\N	\N	\N	\N	org_eis_01	2026-05-26 07:56:19.203	2026-05-26 07:56:19.203
c2966a57c6b5cddf6d5295afe	Client FB0072	+256700000048	\N	\N	\N	\N	org_eis_01	2026-05-26 08:00:16.604	2026-05-26 08:00:16.604
c7b7fdcfd1efb1a59b2372455	Client DD0916	+256700000049	\N	\N	\N	\N	org_eis_01	2026-05-26 08:03:32.706	2026-05-26 08:03:32.706
ce5550e586d4bc709c2598ab0	Client BAC089	+256700000050	\N	\N	\N	\N	org_eis_01	2026-05-29 10:12:36.176	2026-05-29 10:12:36.176
c9f7fcb3a347632e0a9c38dbd	Client 2DFE13	+256700000051	\N	Example Church 50	\N	\N	org_eis_01	2026-05-30 13:47:45.737	2026-05-30 13:47:45.737
c0a21558ee577d62e64fb7ce7	Client 152A96	+256700000052	\N	Example Hotel 51	\N	\N	org_eis_01	2026-06-02 13:05:55.405	2026-06-02 13:05:55.405
c98737d44104a7239785e9a0d	Client E21BFE	+256700000053	\N	\N	\N	\N	org_eis_01	2026-06-06 09:43:52.902	2026-06-06 09:43:52.902
c5baf16cebb2cda53d4863f4c	Client B221FC	+256700000054	client-53@example.test	\N	\N	\N	org_eis_01	2026-06-06 13:13:32.469	2026-06-06 13:13:32.469
c12d3b51eff0b559c7c777175	Client 35918D	+256700000055	\N	\N	\N	\N	org_eis_01	2026-06-08 14:49:07.897	2026-06-08 14:49:07.897
cd630c610dd7ae944d0a1dfb9	Client 73E510	+256700000056	\N	Example Traders 55	\N	\N	org_eis_01	2026-06-08 14:59:36.435	2026-06-08 14:59:36.435
c113cad1fda371b3afdd30713	Client 6B4BC0	+256700000057	\N	\N	\N	\N	org_eis_01	2026-06-08 15:23:31.76	2026-06-08 15:23:31.76
c1e21778cb63fc1759fcfe53c	Client 4299C2	+256700000058	\N	\N	\N	\N	org_eis_01	2026-06-09 13:47:47.757	2026-06-09 13:47:47.757
c62595690ea304ba2a1b3ecc0	Client AB408B	+256700000059	\N	\N	\N	\N	org_eis_01	2026-06-13 09:24:12.735	2026-06-13 09:24:12.735
c22183e0edf6313ab8f35ed3c	Client 760ED3	+256700000060	\N	\N	\N	\N	org_eis_01	2026-06-13 11:52:24.229	2026-06-13 11:52:24.229
ce1d00b8d9550ccdd07633df5	Client C6D0A0	+256700000061	client-60@example.test	\N	\N	\N	org_eis_01	2026-06-15 14:27:27.941	2026-06-15 14:27:27.941
c7bd5d3a57b68feca8c3b5c3e	Client 49B89E	+256700000062	\N	\N	\N	\N	org_eis_01	2026-06-16 13:57:01.63	2026-06-16 13:57:01.63
c64ba0c0fffbdd68ac154d021	Client F6D744	+256700000063	\N	\N	\N	\N	org_eis_01	2026-06-22 09:26:04.439	2026-06-22 09:26:04.439
ce433885a78a8a19de05e4617	Client AE0B95	+256700000064	\N	\N	\N	\N	org_eis_01	2026-06-22 09:33:56.614	2026-06-22 09:33:56.614
c32850455726f942ed11c97f7	Client 74B788	+256700000065	\N	\N	\N	\N	org_eis_01	2026-06-24 09:31:28.239	2026-06-24 09:31:28.239
c32bf6abd68e18bfa63633761	Client 9D35A8	+256700000066	client-65@example.test	\N	\N	\N	org_eis_01	2026-07-03 15:20:25.482	2026-07-03 15:20:25.482
cba0c415381c45432cbfe5cac	Client D0E0EB	+256700000067	\N	\N	\N	\N	org_eis_01	2026-07-07 08:00:22.09	2026-07-07 08:00:22.09
ca089d0f188e585adf4cfb6c7	Client E6C514	+256700000068	\N	\N	\N	\N	org_eis_01	2026-07-07 15:36:38.978	2026-07-07 15:36:38.978
c35ff2999e0eaa9b64feae13b	Client C0ECDF	+256700000069	\N	\N	\N	\N	org_eis_01	2026-07-07 15:38:36.877	2026-07-07 15:38:36.877
cd04eef706390b63ab6c15d36	Client 6AA8F0	+256700000070	\N	\N	\N	\N	org_eis_01	2026-07-09 08:43:21.569	2026-07-09 08:43:21.569
c9e5940bd0a6242fb24d7aa8d	Client 875D31	+256700000071	\N	\N	Plot 70, Kampala	\N	org_eis_01	2026-07-13 07:46:18.67	2026-07-13 07:46:18.67
c4c71d8f46c1b2ad2cc00a779	Client 4E6F06	+256700000072	\N	\N	\N	\N	org_eis_01	2026-07-21 08:44:43.28	2026-07-21 08:44:43.28
cc0ab3a212ce59b589a87e0a3	Client 2B11D3	+256700000073	\N	\N	\N	\N	org_eis_01	2026-07-23 06:30:02.511	2026-07-23 06:30:02.511
c06037c9528391a68477be700	Client CF4A23	+256700000074	client-73@example.test	\N	\N	\N	org_eis_01	2026-07-29 14:05:12.297	2026-07-29 14:05:12.297
c1a552bdde317859771bbd1ed	Client EBF098	+256700000075	\N	\N	\N	\N	org_eis_01	2026-08-06 11:11:33.222	2026-08-06 11:11:33.222
ce5df2a3f87857fbf41ccd8d9	Client 0B70E4	+256700000076	client-75@example.test	\N	\N	\N	org_eis_01	2026-08-06 16:40:04.379	2026-08-06 16:40:04.379
c4df65692bec458a0680bdc5e	Client B32404	+256700000077	\N	\N	\N	\N	org_eis_01	2026-08-07 16:36:35.045	2026-08-07 16:36:35.045
c0190b50bb4afb5499da0f1e8	Client 690993	+256700000078	\N	\N	Plot 77, Kampala	\N	org_eis_01	2026-08-14 10:24:28.398	2026-08-14 10:24:28.398
cab0ab3b30aebe10468233636	Client F1BB50	+256700000079	\N	\N	\N	\N	org_eis_01	2026-08-21 06:45:16.111	2026-08-21 06:45:16.111
c2bdd2ed47fa5020a4453e424	Client 5F1574	+256700000080	\N	\N	\N	\N	org_eis_01	2026-08-21 07:28:57.353	2026-08-21 07:28:57.353
c72dcb9e9502612b58e4c4590	Client 1CB7A0	+256700000081	client-80@example.test	\N	\N	\N	org_eis_01	2026-08-24 13:53:48.589	2026-08-24 13:53:48.589
c1338003d0e8745df6354f5c2	Client 65D09D	+256700000082	client-81@example.test	\N	\N	\N	org_eis_01	2026-08-24 15:39:16.499	2026-08-24 15:39:16.499
ccc6f3c1cdabc3dd1db2ac7d4	Client BC6B25	+256700000083	client-82@example.test	Example Foundation 82	Plot 82, Kampala	\N	org_eis_01	2026-08-25 10:02:46.111	2026-08-25 10:02:46.111
cc0016a2c8bb53ae59234352e	Client CC26B6	+256700000084	client-83@example.test	Example Clinic 83	\N	\N	org_eis_01	2026-08-27 05:27:41.168	2026-08-27 05:27:41.168
c8241725bbcbc3116ed09dd5f	Client 5DE15D	+256700000085	\N	\N	\N	\N	org_eis_01	2026-09-05 12:11:52.134	2026-09-05 12:11:52.134
c994161a63b6288e6b08cd8e3	Client 14F389	+256700000086	\N	Example Foundation 85	\N	\N	org_eis_01	2026-09-07 14:48:38.23	2026-09-07 14:48:38.23
c1276ab63b947dc8a6251e3c7	Client EE9CFD	+256700000087	client-86@example.test	\N	\N	\N	org_eis_01	2026-09-08 09:06:24.874	2026-09-08 09:06:24.874
c76da53a89e837c3b3d03de3e	Client E0E229	+256700000088	\N	Example Safaris 87	\N	\N	org_eis_01	2026-09-08 10:16:48.071	2026-09-08 10:16:48.071
ccd58cb08bcbce2dd6764a6c0	Client D535CF	+256700000089	\N	\N	\N	Prefers a call before collection.	org_eis_01	2026-07-04 09:32:12.208	2026-08-28 13:48:15.88
cfde142d7325237e8fe128785	Client C1BFA7	+256700000090	\N	Example Clinic 89	\N	\N	org_eis_01	2026-05-15 11:32:48.985	2026-05-15 11:32:48.985
c5723f45fd87773bece643938	Client 6A3317	+256700000091	\N	Example Media 90	\N	\N	org_eis_01	2026-05-30 13:50:06.668	2026-06-24 14:22:16.684
c05ad596fc96557d831bec402	Client 35F4AD	+256700000092	\N	Example Clinic 91	\N	\N	org_eis_01	2026-05-30 13:52:37.72	2026-05-30 13:52:37.72
cfd9685d4206a5379aa621286	Client 850DA1	+256700000093	client-92@example.test	Example Safaris 92	Plot 92, Kampala	\N	org_eis_01	2026-07-07 15:40:37.851	2026-08-25 15:35:38.646
ce241b88b6f2412c386929b4c	Client 228875	+256700000094	client-93@example.test	Example Hotel 93	\N	\N	org_eis_01	2026-07-14 11:20:32.355	2026-08-06 07:49:50.84
c66319ec6ef929abf6b97cee1	Client 1D2EE8	+256700000095	client-94@example.test	Example Foundation 94	Plot 94, Kampala	\N	org_eis_01	2026-07-15 08:19:02.374	2026-08-03 11:39:25.324
c86a76adbbe211b162769eda3	Client F6CA1A	+256700000096	client-95@example.test	Example Foundation 95	\N	\N	org_eis_01	2026-08-13 13:30:16.935	2026-09-07 14:49:58.006
\.


--
-- Data for Name: ClientMergeRecord; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ClientMergeRecord" (id, "orgId", "sourceClientId", "targetClientId", "mergedById", reason, "snapshotJson", "mergedAt") FROM stdin;
\.


--
-- Data for Name: ClientNote; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ClientNote" (id, "clientId", "authorId", body, "createdAt") FROM stdin;
\.


--
-- Data for Name: CommunicationPolicy; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."CommunicationPolicy" (id, status, "dashboardEnabled", "whatsappEnabled", "emailEnabled", "templateKey", "nudge1Hours", "nudge2Hours", "orgId", "createdAt", "updatedAt") FROM stdin;
c25f6167a6e7541f604a503cd	RECEIVED	t	f	f	JOB_CREATED	\N	\N	org_eis_01	2026-04-28 20:42:36.948	2026-05-21 21:04:29.131
cc90ffd604b291844750ba105	DIAGNOSING	t	f	f	JOB_STATUS_UPDATE	\N	\N	org_eis_01	2026-04-28 20:42:48.479	2026-05-21 21:04:29.326
c8ec7a781c13c3976cc510c09	AWAITING_APPROVAL	t	f	f	JOB_STATUS_UPDATE	\N	\N	org_eis_01	2026-04-28 20:43:06.345	2026-05-21 21:04:29.682
cc41fef56158b265ed7fc6736	CLOSED	t	f	f	JOB_STATUS_UPDATE	\N	\N	org_eis_01	2026-04-28 20:45:44.717	2026-05-21 21:04:30.403
c383c79a190105a77746e3275	COMPLETED	t	f	f	JOB_COMPLETED	\N	\N	org_eis_01	2026-04-28 20:45:46.1	2026-05-21 21:04:30.225
cd6b8d963638bb72efada62e7	READY_FOR_PICKUP	t	f	f	READY_FOR_PICKUP_NUDGE_1	24	72	org_eis_01	2026-04-28 20:45:48.648	2026-05-21 21:04:30.044
c0f6f9aa03a55a807d707d7af	IN_REPAIR	t	f	f	JOB_STATUS_UPDATE	\N	\N	org_eis_01	2026-04-28 20:45:49.864	2026-05-21 21:04:29.859
ca42452b15d3b90fdffd27586	REFERRED	t	f	f	JOB_STATUS_UPDATE	\N	\N	org_eis_01	2026-04-28 20:45:54.794	2026-05-21 21:04:29.504
\.


--
-- Data for Name: CommunicationTemplate; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."CommunicationTemplate" (id, key, channel, label, subject, body, variables, "metaTemplateName", "metaLanguageCode", "isActive", "orgId", "createdAt", "updatedAt") FROM stdin;
c8e818c2bf37ee24217c1a9f6	REPAIR_REQUEST_CONFIRMATION	WHATSAPP	Repair request confirmation	\N	Hello {customerName},\n\nThank you for submitting your repair request ({requestNumber}).\n\nWe have received your device and will contact you shortly to confirm the diagnosis and timeline.\n\nBest regards,\nEagle Info Solutions	["customerName","requestNumber"]	repair_request_confirmation_v2	en	t	org_eis_01	2026-04-28 20:16:14.394	2026-05-21 21:13:03.844
c15e6450ec6ba8a9fea9404f0	FRONT_DESK_APPROVED	WHATSAPP	Intake approved	\N	Hello {customerName},\n\nYour repair request ({requestNumber}) has been APPROVED.\n\nPlease bring your device to our shop at your convenience.\n\nBest regards,\nEagle Info Solutions	["customerName","requestNumber"]	front_desk_approved_v2	en	t	org_eis_01	2026-04-28 20:16:14.518	2026-05-21 21:13:04.016
cd7f9a1e45f8114e9ffd03330	FRONT_DESK_REJECTED	WHATSAPP	Intake rejected	\N	Hello {customerName},\n\nUnfortunately, we are unable to process your repair request ({requestNumber}) at this time.\n\nPlease contact us for more information.\n\nBest regards,\nEagle Info Solutions	["customerName","requestNumber"]	front_desk_rejected_v2	en	t	org_eis_01	2026-04-28 20:16:14.614	2026-05-21 21:13:04.162
c473576edc28be0005da70826	JOB_CREATED	WHATSAPP	Job created	\N	Hello {customerName},\n\nYour device has been registered as Job #{jobNumber}.\n\nWe will update you as the repair progresses.\n\nBest regards,\nEagle Info Solutions	["customerName","jobNumber"]	job_created_v2	en	t	org_eis_01	2026-04-28 20:16:14.724	2026-05-21 21:13:04.303
cbe1e478db1c605816af817a9	JOB_COMPLETED	WHATSAPP	Job completed	\N	Hello {customerName},\n\nGreat news! Your device (Job #{jobNumber}) is ready for pickup.\n\nPlease visit our shop to collect your device.\n\nBest regards,\nEagle Info Solutions	["customerName","jobNumber"]	job_completed_v2	en	t	org_eis_01	2026-04-28 20:16:14.817	2026-05-21 21:13:04.451
cf0bd71e0aa96c3aa41a5bc81	JOB_STATUS_UPDATE	WHATSAPP	Generic job status update (WhatsApp)	\N	Hello {customerName},\n\nUpdate on Job #{jobNumber}:\nStatus: {newStatusLabel}\n\nBest regards,\nEagle Info Solutions	["customerName","jobNumber","newStatusLabel"]	job_status_update_v2	en	t	org_eis_01	2026-04-28 20:16:14.925	2026-05-21 21:13:04.602
c580af506957e1328f2680c32	JOB_STATUS_UPDATE	EMAIL	Generic job status update (Email)	Update on Job #{jobNumber}	Hello {customerName},\n\nUpdate on Job #{jobNumber}:\nStatus: {newStatusLabel}\n\nBest regards,\nEagle Info Solutions	["customerName","jobNumber","newStatusLabel"]	job_status_update_v2	en	t	org_eis_01	2026-04-28 20:16:15.054	2026-05-21 21:13:04.602
cd99d95cd79e342b6709be03e	READY_FOR_PICKUP_NUDGE_1	WHATSAPP	Ready for pickup (nudge 1)	\N	Hello {customerName},\n\nReminder: Your device for Job #{jobNumber} is ready for pickup.\n\nPlease visit us to collect it.\n\nEagle Info Solutions	["customerName","jobNumber"]	ready_for_pickup_nudge_1_v2	en	t	org_eis_01	2026-04-28 20:16:15.16	2026-05-21 21:13:04.743
c9663053c5005b79586fad2f2	READY_FOR_PICKUP_NUDGE_1	EMAIL	Ready for pickup (nudge 1) (Email)	Pickup reminder: Job #{jobNumber}	Hello {customerName},\n\nReminder: Your device for Job #{jobNumber} is ready for pickup.\n\nPlease visit us to collect it.\n\nEagle Info Solutions	["customerName","jobNumber"]	ready_for_pickup_nudge_1_v2	en	t	org_eis_01	2026-04-28 20:16:15.28	2026-05-21 21:13:04.743
c9bbc939e18ba1425d3a25228	READY_FOR_PICKUP_NUDGE_2	WHATSAPP	Ready for pickup (nudge 2)	\N	Hello {customerName},\n\nFinal reminder: Job #{jobNumber} is still ready for pickup.\n\nIf you need delivery, reply and we will advise.\n\nEagle Info Solutions	["customerName","jobNumber"]	ready_for_pickup_nudge_2_v2	en	t	org_eis_01	2026-04-28 20:16:15.406	2026-05-21 21:13:04.888
c93cee6e010c6633fc84efb50	READY_FOR_PICKUP_NUDGE_2	EMAIL	Ready for pickup (nudge 2) (Email)	Final pickup reminder: Job #{jobNumber}	Hello {customerName},\n\nFinal reminder: Job #{jobNumber} is still ready for pickup.\n\nIf you need delivery, reply and we will advise.\n\nEagle Info Solutions	["customerName","jobNumber"]	ready_for_pickup_nudge_2_v2	en	t	org_eis_01	2026-04-28 20:16:15.528	2026-05-21 21:13:04.888
\.


--
-- Data for Name: CommunicationTemplateVersion; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."CommunicationTemplateVersion" (id, "orgId", "templateId", version, status, subject, body, variables, "approvedAt", "createdById", "createdAt") FROM stdin;
\.


--
-- Data for Name: Complaint; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Complaint" (id, "orgId", "complaintNumber", status, category, channel, "jobId", "saleId", "clientName", "clientPhone", "clientEmail", description, "expectedResolution", "assignedToId", "internalNotes", resolution, "acknowledgedAt", "investigatingAt", "resolvedAt", "closedAt", "satisfactionRating", "satisfactionComment", "ratedAt", "createdAt", "updatedAt", "clientId") FROM stdin;
\.


--
-- Data for Name: Conversation; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Conversation" (id, "orgId", channel, "clientId", "jobId", "repairRequestId", "assignedToId", status, subject, "lastMessageAt", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: ConversationMessage; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ConversationMessage" (id, "orgId", "conversationId", direction, channel, sender, recipient, body, "outboundMessageId", "inboundMessageId", "providerMessageId", "sentAt", "receivedAt", "createdAt") FROM stdin;
\.


--
-- Data for Name: CreditNote; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."CreditNote" (id, "orgId", "saleId", "invoiceId", "creditNoteNumber", currency, "exchangeRateToBase", "totalAmount", "issuedAt", reason, "itemsReceivedBackAt", "itemsReceivedBackById", "itemsReceivedBackNote", "createdById", "createdAt") FROM stdin;
\.


--
-- Data for Name: CreditNoteItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."CreditNoteItem" (id, "creditNoteId", "partId", description, quantity, "unitPrice", "lineTotal", "saleUomFactor", "createdAt") FROM stdin;
\.


--
-- Data for Name: CustomerApproval; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."CustomerApproval" (id, "orgId", "jobId", "approvalType", status, amount, currency, "exchangeRateToBase", "requestedById", "respondedByName", "responseNote", "requestedAt", "respondedAt") FROM stdin;
\.


--
-- Data for Name: CustomerConsent; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."CustomerConsent" (id, "orgId", "clientId", "consentType", channel, granted, source, "capturedAt", "expiresAt", note) FROM stdin;
\.


--
-- Data for Name: DeliveryNote; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."DeliveryNote" (id, "orgId", "saleId", "invoiceId", "deliveryNoteNumber", "deliveredAt", "deliveryMethod", "deliveredByName", "receivedByName", "receivedBySignatureText", note, "createdById", "createdAt") FROM stdin;
c81bea8ffb6667a434254aed6	org_eis_01	\N	ccac42b897a2821fa4d09d821	EIS/DN/2026/0001	2026-08-21 07:48:28.123	\N	Staff 1	Client 1	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-21 07:48:28.123
ca1dd97c0a35461e8903288ed	org_eis_01	\N	c18c53f830e8b74af9f93906d	EIS/DN/2026/0002	2026-08-28 10:46:49.133	DELIVERY	Staff 2	Client 2	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-28 10:46:49.133
cb7d32d5c7b2ddcba9cbb3fbb	org_eis_01	\N	c0d912c86b560436a7507d69a	EIS/DN/2026/0003	2026-09-07 12:33:01.575	\N	Staff 3	Client 3	\N	\N	c2fc583a2caf72b9c98439bf1	2026-09-07 12:33:01.575
\.


--
-- Data for Name: DeliveryNoteItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."DeliveryNoteItem" (id, "deliveryNoteId", "saleItemId", "partId", description, quantity) FROM stdin;
c1d17cdfe0ead9a0f5d9f0bf1	c81bea8ffb6667a434254aed6	\N	\N	Laptop battery 4 cell	10
c8482f9180cfdb88e5bbbb63d	ca1dd97c0a35461e8903288ed	\N	\N	Laptop battery 4 cell	2
c7c88b439929948ccee2039cd	cb7d32d5c7b2ddcba9cbb3fbb	\N	\N	Refurbished laptop i5 8/256	1
\.


--
-- Data for Name: Department; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Department" (id, "orgId", name, code, "createdAt") FROM stdin;
\.


--
-- Data for Name: Device; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Device" (id, "clientId", "orgId", "deviceType", brand, model, "serialOrImei", accessories, "physicalNotes", "createdAt", "updatedAt") FROM stdin;
cb22f2b3edbb7c621a06a52b8	c069990a8b2064dc890482c14	org_eis_01	WINDOWS_PC	DELL INC	DELL	\N	\N	\N	2026-04-12 05:51:41.509	2026-04-12 05:51:41.509
c62b26822e6761b259a16d82f	c069990a8b2064dc890482c14	org_eis_01	WINDOWS_PC	Acer	Aspire 5	\N	\N	\N	2026-04-12 05:51:41.827	2026-04-12 05:51:41.827
c22eebe74d330813b1f352281	c341a4a900a2748b5b704c0da	org_eis_01	PHONE_IPHONE	iphone	12	\N	\N	\N	2026-04-15 17:28:29.984	2026-04-15 17:28:29.984
c4c178bad22199147ffec787b	c59022521c86e7a678368848c	org_eis_01	MAC	macbook pro	13inch	TEST-SERIAL-4	Charger	Clean	2026-04-18 22:21:00.468	2026-04-18 22:21:00.468
c25848f30d117ce3230db1d08	ceff9a55f2192a3e2e1955d15	org_eis_01	MAC	Apple	**	TEST-SERIAL-5	\N	\N	2026-04-18 22:30:03.943	2026-04-18 22:30:03.943
c9ca2029e9bcb7c3bf04944f7	c6dc383f7aa2d3d9b24061060	org_eis_01	PHONE_IPHONE	Apple	iPhone 14 Plus	\N	Case	Two screws missing	2026-04-24 16:39:07.316	2026-04-24 16:39:07.316
c7dec20756539d7f6fbb2eec2	c62d84e1fef84e171ee677f3d	org_eis_01	WINDOWS_PC	DELL INC	DELL	\N	Charger	\N	2026-04-27 08:39:03.126	2026-04-27 08:39:03.126
c66546d1af0e5fadd5e87d13e	c230c2eac444a57fb131025ac	org_eis_01	MAC	Apple	iMac 24	TEST-SERIAL-8	Charger	Clean	2026-04-27 09:49:58.607	2026-04-27 09:49:58.607
c70c97f6901b7a5c7e068c3dd	cec8dbeea62ab017e7237b219	org_eis_01	PHONE_IPHONE	iphone	12	\N	\N	\N	2026-04-28 12:39:00.624	2026-04-28 12:39:00.624
c3a8cac8fb2a2a59c142b24cb	c1c06dd1711fd9c7899cbd917	org_eis_01	TABLET	Canon	Pixma	\N	\N	\N	2026-04-28 12:43:14.721	2026-04-28 12:43:14.721
cd2f2feee27cc63b59f5e7369	ca4ec69aa8db1264abf655897	org_eis_01	MAC	Mac mini	M2	\N	\N	\N	2026-04-28 12:46:06.509	2026-04-28 12:46:06.509
c18703d814cc39d8c110a8ba3	ca4ec69aa8db1264abf655897	org_eis_01	MAC	macbook pro	13inch	\N	\N	\N	2026-04-28 12:46:06.87	2026-04-28 12:46:06.87
cb78eb5e787d4298c3695ec78	c6dc383f7aa2d3d9b24061060	org_eis_01	PHONE_IPHONE	Apple	iPhone 13	\N	Bag and charger	\N	2026-04-28 14:58:38.603	2026-04-28 14:58:38.603
c8813315414f057367963a4ca	c341a4a900a2748b5b704c0da	org_eis_01	PHONE_IPHONE	iphone	12	\N	\N	\N	2026-04-28 21:16:10.95	2026-04-28 21:16:10.95
ced147e20fb548932b8ac39ac	c4df6b05d3faae064b08e0a15	org_eis_01	WINDOWS_PC	DELL INC	DELL	\N	\N	\N	2026-05-01 10:44:08.648	2026-05-01 10:44:08.648
ce6d80741d3578fcb918dcb0f	c34e67bcbb29ce3d1b96df183	org_eis_01	MAC	Mac mini	M2	\N	\N	Clean	2026-05-01 14:11:04.664	2026-05-01 14:11:04.664
c874828b70c60166d09f610a3	c570aeafd4bfd51d245a55d96	org_eis_01	MAC	Apple	Unknown	TEST-SERIAL-17	\N	\N	2026-05-04 10:35:08.249	2026-05-04 10:35:08.249
ca590a97a9a606f3fedd5475c	cd9a749766011fa9512c3e83e	org_eis_01	MAC	Apple	Unknown	\N	Charger	\N	2026-05-04 14:02:16.838	2026-05-04 14:02:16.838
cb778f7f2db45cf343aaa9512	c70b50c96a0aec4d097e869e7	org_eis_01	MAC	Apple	MacBook Pro 14	\N	none	\N	2026-05-04 14:09:25.204	2026-05-04 14:09:25.204
c9ca90cf59816544be534d0c1	cedf12c4efee30a4fdd530b9d	org_eis_01	MAC	Apple	MacBook Air 13 2019	\N	\N	\N	2026-05-04 14:13:40.26	2026-05-04 14:13:40.26
c98d97ebc950b000ec8262a09	c0ccbd330d03fadbde7a6b711	org_eis_01	PHONE_IPHONE	Apple	iPhone 14 Plus	\N	\N	\N	2026-05-04 14:20:56.659	2026-05-04 14:20:56.659
c414d518448202762e814633b	ca332397556dfab99b2b1e120	org_eis_01	WINDOWS_PC	Acer	Aspire 5	TEST-SERIAL-22	\N	Clean	2026-05-06 10:46:46.56	2026-05-06 10:46:46.56
c6f987471da5aec4f01e4c2bc	c46d06e5c0850ac15b62702b4	org_eis_01	MAC	Apple	iMac 24	\N	Case	\N	2026-05-07 11:11:28.735	2026-05-07 11:11:28.735
ca90a1c6fcbb89de5c109f3d7	ce2dbdbe4a956233e5b56d41e	org_eis_01	MAC	macbook pro	13inch	\N	\N	\N	2026-05-07 14:08:23.334	2026-05-07 14:08:23.334
ca24c6935d2e75474887e1db5	c2f12d47c958388e044123458	org_eis_01	MAC	Apple	MacBook Pro 14	\N	\N	\N	2026-05-09 10:18:40.566	2026-05-09 10:18:40.566
c6669bc33138e912a1af678dc	ce3fd2c8e53821a8b48f02508	org_eis_01	MAC	MacBook	Air	\N	\N	\N	2026-05-09 10:23:02.847	2026-05-09 10:23:02.847
c1c14f901f4a97d894a94209c	c38f4c5765b0eb8d7ea354dc8	org_eis_01	WINDOWS_PC	HP	ProBook 450 G8	\N	\N	\N	2026-05-11 09:10:12.663	2026-05-11 09:10:12.663
ce0b9feb3ad916aae96d1451f	cd7c5fa577dd14348ee474a6a	org_eis_01	MAC	Apple	Unknown	\N	\N	\N	2026-05-15 08:01:31.905	2026-05-15 08:01:31.905
ca535cb5e74de06536b0e0198	cd9a749766011fa9512c3e83e	org_eis_01	MAC	MacBook	Air	\N	\N	\N	2026-05-15 08:10:13.126	2026-05-15 08:10:13.126
c266c143944e1562f7f2f9743	cfde142d7325237e8fe128785	org_eis_01	WINDOWS_PC	Dell	Latitude 5420	\N	\N	\N	2026-05-15 11:32:49.071	2026-05-15 11:32:49.071
cbd97d19e7448c28d3b98250c	c1a5923bc189deb4083a9d52e	org_eis_01	MAC	MacBook	Air	\N	Case	Two screws missing	2026-05-16 14:29:27.986	2026-05-16 14:29:27.986
cecf6793485d055d014e280d8	c2f12d47c958388e044123458	org_eis_01	MAC	Apple	Unknown	\N	\N	\N	2026-05-21 06:51:29.067	2026-05-21 06:51:29.067
c8157ca1526f0575941966c71	c954462ff204d955e2c93da72	org_eis_01	PHONE_IPHONE	iPhone	XR Black	TEST-SERIAL-33	\N	\N	2026-05-26 07:56:19.415	2026-05-26 07:56:19.415
c363f6883b098caff9ea21c7f	c2966a57c6b5cddf6d5295afe	org_eis_01	WINDOWS_PC	HP Pavilion	Pavilion 15	TEST-SERIAL-34	\N	\N	2026-05-26 08:00:16.816	2026-05-26 08:00:16.816
cc2f797be3f4a1b08a077b203	c7b7fdcfd1efb1a59b2372455	org_eis_01	PHONE_ANDROID	Samsung	S21	\N	\N	\N	2026-05-26 08:03:32.833	2026-05-26 08:03:32.833
c7189b6bbd05e66ccec50934a	ce5550e586d4bc709c2598ab0	org_eis_01	MAC	macbook pro	13inch	\N	\N	not powering	2026-05-29 10:12:36.34	2026-05-29 10:12:36.34
cf7bbe627b2db31f270fbd5ce	c9f7fcb3a347632e0a9c38dbd	org_eis_01	PHONE_IPHONE	iPhone	XR Black	\N	None	not powering	2026-05-30 13:47:45.857	2026-05-30 13:47:45.857
c94237f5500a3525c4be1c3da	c5723f45fd87773bece643938	org_eis_01	MAC	macbook pro	13inch	\N	Charger	\N	2026-05-30 13:50:06.831	2026-05-30 13:50:06.831
c30bcbc55407ffdee0374ee83	c05ad596fc96557d831bec402	org_eis_01	TABLET	JBL	Speaker	\N	Bag and charger	\N	2026-05-30 13:52:37.834	2026-05-30 13:52:37.834
c447ee74e3b3cec897ea1b277	c0a21558ee577d62e64fb7ce7	org_eis_01	MAC	Apple	iMac 24	\N	None	Clean	2026-06-02 13:05:55.527	2026-06-02 13:05:55.527
cede7191b9923745fd0424883	c2530da55633b84c7b190d65c	org_eis_01	MAC	Apple	MacBook Air 13 2019	TEST-SERIAL-41	\N	Two screws missing	2026-06-06 09:11:20.595	2026-06-06 09:11:20.595
c0f74e4a13ac591c35108aa20	c2530da55633b84c7b190d65c	org_eis_01	MAC	Apple	**	TEST-SERIAL-42	\N	Scratches on the lid	2026-06-06 09:11:21.927	2026-06-06 09:11:21.927
cf95042f1d9542c7a948a6a81	c98737d44104a7239785e9a0d	org_eis_01	MAC	Apple	MacBook Pro 14	\N	\N	Two screws missing	2026-06-06 09:43:53.057	2026-06-06 09:43:53.057
c76b790c620d70f05f66413b9	c12d3b51eff0b559c7c777175	org_eis_01	PHONE_IPHONE	iPhone	XR Black	\N	\N	\N	2026-06-08 14:49:08.084	2026-06-08 14:49:08.084
c9dfe76bb32be142ab3824b81	cd630c610dd7ae944d0a1dfb9	org_eis_01	WINDOWS_PC	HP	ProBook 450 G8	\N	Charger	\N	2026-06-08 14:59:36.571	2026-06-08 14:59:36.571
cb764749dc487e05bf540a6e3	c113cad1fda371b3afdd30713	org_eis_01	PHONE_IPHONE	iphone	12	\N	none	\N	2026-06-08 15:23:32.075	2026-06-08 15:23:32.075
ca2412905f45781eca563423f	c62595690ea304ba2a1b3ecc0	org_eis_01	PHONE_IPHONE	Apple	iPhone 14 Plus	TEST-SERIAL-47	none	\N	2026-06-13 09:24:13.463	2026-06-13 09:24:13.463
c86f359f1082104b676dbf084	c22183e0edf6313ab8f35ed3c	org_eis_01	MAC	Apple	MacBook Pro 14	TEST-SERIAL-48	None	not powering	2026-06-13 11:52:24.422	2026-06-13 11:52:24.422
c2e4b741f78961df53f305d3d	c7bd5d3a57b68feca8c3b5c3e	org_eis_01	MAC	macbook pro	13inch	TEST-SERIAL-49	\N	\N	2026-06-16 13:57:02.135	2026-06-16 13:57:02.135
cc419f739d104acd3ed886a5f	c2f6c0194da479d9e0520fa41	org_eis_01	MAC	Apple	iMac 24	\N	\N	\N	2026-06-27 15:54:55.732	2026-06-27 15:54:55.732
ce2ba07af8ad1e4330cba27b6	c3070145d083894b2a91968f1	org_eis_01	MAC	macbook pro	13inch	\N	\N	\N	2026-07-03 15:03:49.485	2026-07-03 15:03:49.485
c5d9c09a9ddaf7a2329731219	c32bf6abd68e18bfa63633761	org_eis_01	PHONE_ANDROID	Tecno	Spark 20	\N	\N	\N	2026-07-03 15:20:25.736	2026-07-03 15:20:25.736
cdd8d3c6828bd27307ba99778	ca089d0f188e585adf4cfb6c7	org_eis_01	MAC	Apple	Unknown	\N	Charger	\N	2026-07-07 15:36:39.17	2026-07-07 15:36:39.17
c3447fa7dd0110235351dd09f	c35ff2999e0eaa9b64feae13b	org_eis_01	MAC	Apple	Unknown	\N	\N	\N	2026-07-07 15:38:37.196	2026-07-07 15:38:37.196
c110a9d0948625cea4956b2e1	c2530da55633b84c7b190d65c	org_eis_01	WINDOWS_PC	Dell	Latitude 5420	\N	\N	\N	2026-07-07 15:40:08.597	2026-07-07 15:40:08.597
c581bf4213d3879e1f74051ea	c28da01329ba212472103b99d	org_eis_01	WINDOWS_PC	Dell	Latitude 5420	\N	\N	\N	2026-07-15 08:24:06.701	2026-07-15 08:24:06.701
cf7b038aad44da6964a88d6ee	cc0ab3a212ce59b589a87e0a3	org_eis_01	MAC	macbook pro	13inch	\N	Case	not powering	2026-07-23 06:30:02.7	2026-07-23 06:30:02.7
c0bd0cd112173678efccc319d	cab0ab3b30aebe10468233636	org_eis_01	MAC	macbook pro	13inch	\N	\N	Cracked back	2026-08-21 06:45:16.201	2026-08-21 06:45:16.201
cc6230b4c67b41bc43d084295	c2bdd2ed47fa5020a4453e424	org_eis_01	OTHER	Epson Printer	Epson	\N	\N	\N	2026-08-21 07:28:57.714	2026-08-21 07:28:57.714
c51b8a1702e11b36daccf1ff6	c8241725bbcbc3116ed09dd5f	org_eis_01	MAC	Apple	iMac 24	\N	\N	Cracked back	2026-09-05 12:11:52.22	2026-09-05 12:11:52.22
cd4e4339ce89c69debee98498	c5caf6268a1326983baa97dfc	org_eis_01	MAC	MacBook	Air	TEST-SERIAL-61	\N	Clean	2026-05-06 10:30:52.291	2026-05-06 10:30:52.291
\.


--
-- Data for Name: DeviceSpecification; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."DeviceSpecification" (id, "orgId", "deviceId", key, value, source, "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: DiagnosisReport; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."DiagnosisReport" (id, "orgId", "jobId", "authorId", visibility, summary, findings, "recommendedWork", "riskNotes", "createdAt", "updatedAt") FROM stdin;
c25210f7c167be9571936c9e0	org_eis_01	c3c30a3f03416d2e60fc382ee	c2fc583a2caf72b9c98439bf1	CLIENT	The device was brought in with this report: camera not focusing. The assessment confirms the fault.	Short circuit near the charging port. No other fault was seen during testing.	Charging port replaced, then a full function test.	The device will be tested after repair. Parts fitted carry the supplier's warranty.	2026-08-05 16:01:07.582	2026-08-05 16:02:18.846
ce354d0213acecaa588f2648a	org_eis_01	c91cb4c216c9d409cd611b394	c2fc583a2caf72b9c98439bf1	CLIENT	The device was brought in with this report: keyboard keys not responding. The assessment confirms the fault.	Battery worn out. No other fault was seen during testing.	Screen replaced and tested, then a full function test.	The device will be tested after repair. Parts fitted carry the supplier's warranty.	2026-08-27 13:06:09.508	2026-08-27 13:06:34.489
ce0fa3aad9a577d1cedbe70b2	org_eis_01	c4959fdd7db328005c4ffc3be	c2fc583a2caf72b9c98439bf1	CLIENT	The device was brought in with this report: not powering. The assessment confirms the fault.	Short circuit near the charging port. No other fault was seen during testing.	BIOS flashed, then a full function test.	The device will be tested after repair. Parts fitted carry the supplier's warranty.	2026-08-05 15:22:32.266	2026-08-05 15:23:49.731
cf2a7c44080d627fb95b0f4bb	org_eis_01	cbdda512169510427740291f0	c2fc583a2caf72b9c98439bf1	CLIENT	The device was brought in with this report: keyboard keys not responding. The assessment confirms the fault.	No fault found on the board. No other fault was seen during testing.	Screen replaced and tested, then a full function test.	The device will be tested after repair. Parts fitted carry the supplier's warranty.	2026-08-05 15:36:14.944	2026-08-05 15:37:38.012
c5240885a8fd51a595d772d07	org_eis_01	c541dd6fc77965dc63d0fa9dd	c2fc583a2caf72b9c98439bf1	CLIENT	The device was brought in with this report: screen flickers. The assessment confirms the fault.	Storage failing. No other fault was seen during testing.	Screen replaced and tested, then a full function test.	The device will be tested after repair. Parts fitted carry the supplier's warranty.	2026-08-05 15:43:18.602	2026-08-05 15:45:09.542
c254fd5dbc65807b14bb77ce3	org_eis_01	c8739fbf7205c5cad3c7ca2e7	c2fc583a2caf72b9c98439bf1	CLIENT	The device was brought in with this report: not powering. The assessment confirms the fault.	Liquid marks on the board. No other fault was seen during testing.	keyboard replacement, then a full function test.	The device will be tested after repair. Parts fitted carry the supplier's warranty.	2026-08-27 13:07:11.833	2026-08-27 13:07:54.255
c0df20df332c0951bb784ee2b	org_eis_01	cfe15c78991c22da8b70da97b	c2fc583a2caf72b9c98439bf1	CLIENT	The device was brought in with this report: screen flickers. The assessment confirms the fault.	Short circuit near the charging port. No other fault was seen during testing.	Battery replacement, then a full function test.	The device will be tested after repair. Parts fitted carry the supplier's warranty.	2026-09-03 04:47:14.692	2026-09-03 04:53:50.36
c7d6c5f2cba043df5c3aa5b0a	org_eis_01	c9e2ca83eaec22aa64cd46ced	c2fc583a2caf72b9c98439bf1	CLIENT	The device was brought in with this report: screen flickers. The assessment confirms the fault.	No fault found on the board. No other fault was seen during testing.	BIOS flashed, then a full function test.	The device will be tested after repair. Parts fitted carry the supplier's warranty.	2026-08-06 07:46:51.343	2026-08-06 07:47:18.648
cabbd1a8d3f1faf273b74191e	org_eis_01	c1e7c748bb76ad8fe1e425b91	c2fc583a2caf72b9c98439bf1	CLIENT	The device was brought in with this report: keyboard keys not responding. The assessment confirms the fault.	Keyboard membrane damaged. No other fault was seen during testing.	System software installed again, then a full function test.	The device will be tested after repair. Parts fitted carry the supplier's warranty.	2026-08-18 13:23:02.594	2026-08-18 13:24:40.206
c670bdb73b848ff7c6ce08203	org_eis_01	c92ceb4b72faaf5c5d8c9d99f	c2fc583a2caf72b9c98439bf1	CLIENT	The device was brought in with this report: no sound from the speakers. The assessment confirms the fault.	Keyboard membrane damaged. No other fault was seen during testing.	Fan cleaned, thermal paste renewed, then a full function test.	The device will be tested after repair. Parts fitted carry the supplier's warranty.	2026-08-05 15:28:38.387	2026-08-05 15:30:39.074
\.


--
-- Data for Name: DocumentBrandingSettings; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."DocumentBrandingSettings" (id, "orgId", "companyName", "companyTagline", "companyAddressLine1", "companyAddressLine2", "companyContacts", "companyEmail", "companyWebsite", "companyTaxId", "companyLogoUrl", "companyLogoKey", "documentTitle", "quotePrefix", "quoteFormat", "quoteValidityDays", "sequencePadLength", "vatDefaultApplicable", "vatRatePercent", "vatInclusive", "vatLabel", "termsText", "footerText", "paymentInstructions", "paymentAccounts", "signatureCompanyLabel", "signatureClientLabel", "primaryColor", "secondaryColor", "accentColor", "backgroundColor", "surfaceColor", "borderColor", "invoiceTemplateKey", "quotationTemplateKey", "jobCardTemplateKey", "receiptTemplateKey", "updatedAt") FROM stdin;
org_eis_01	org_eis_01	Eagle Info Solutions	SMC LIMITED	Nalubega Complex, 1st Floor	Shop L28, Bombo Road Opposite Watoto Church	+256700000000	accounts@example.test	www.eagleinfosolutions.com	\N	\N	\N	Job Card	EIS	{PREFIX} {M}/{YYYY}/{SEQ}	30	4	f	18.000000	f	VAT	Quotation valid for 30 days from date issued. Repair work begins only after approval is recorded. Parts availability may affect final timeline. Hidden pre-existing faults may affect final outcome. Uncollected devices may attract storage fees after notice.	Powered by Duuka Pro Max — Eagle Info's repair & business management platform. care.eagleinfosolutions.com	Pay on collection.	Example Bank — 0000000000	Signed by: Eagle Info Solutions	Signed by: Client	#000000	#d4af37	#d4af37	#ffffff	#f5f5f5	#e5e5e5	invoice_classic	quote_classic	job_card_classic	receipt_classic	2026-06-06 20:29:19
\.


--
-- Data for Name: DocumentSequence; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."DocumentSequence" (id, "orgId", type, year, value, "updatedAt", month) FROM stdin;
cf7715432dd6fbbe79be50110	org_eis_01	INV	2026	56	2026-09-08 10:17:30.05	0
c2e497966e6976e76593630a1	org_eis_01	RCT	2026	49	2026-09-08 10:17:39.962	0
cc732079aee11f60ecbe20378	org_eis_01	JE	2026	58	2026-09-08 10:17:41.45	0
c02ffc47edf055be01ba7910b	org_eis_01	QT	2026	14	2026-09-03 04:56:29.106	0
c643a18bfc6bda167a002b2a9	org_eis_01	DN	2026	3	2026-09-07 12:33:01.441	0
\.


--
-- Data for Name: DocumentTaxLine; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."DocumentTaxLine" (id, "orgId", "documentType", "documentId", "taxLabel", "taxRate", "taxableAmount", "taxAmount", "createdAt") FROM stdin;
\.


--
-- Data for Name: Expense; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Expense" (id, "orgId", "expenseNumber", category, description, amount, currency, "exchangeRateToBase", "paidAt", method, "supplierId", "branchId", reference, notes, "createdById", "createdAt", "dueAt", "paidAmount") FROM stdin;
c4a181fefab6990a12823a91a	org_eis_01	EXP-2026-0002	RENT	Delivery fees	1402500.00	UGX	\N	2026-06-05 00:00:00	BANK_TRANSFER	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:25:01.499	\N	1402500.00
cd86acc49823ec84c6bd0b5b1	org_eis_01	EXP-2026-0003	SALARIES	Shop rent	875000.00	UGX	\N	2026-06-04 00:00:00	CASH	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:25:58.566	\N	875000.00
c12ad598c3e4d36648d59881f	org_eis_01	EXP-2026-0006	OTHER	Internet bundle	56000.00	UGX	\N	2026-06-05 00:00:00	CASH	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:29:50.234	\N	56000.00
c4b615b1d9bef2c864f58c7be	org_eis_01	EXP-2026-0007	OTHER	Generator fuel	22750.00	UGX	\N	2026-06-05 00:00:00	CASH	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:30:53.287	\N	22750.00
c70eb63c782e382ef433791d9	org_eis_01	EXP-2026-0008	MARKETING	Staff lunch	93000.00	UGX	\N	2026-06-01 00:00:00	CASH	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:31:33.323	\N	93000.00
cb11b55ea2f65a407d2ad1f2f	org_eis_01	EXP-2026-0010	MAINTENANCE	Cleaning	34000.00	UGX	\N	2026-06-01 00:00:00	MOBILE_MONEY	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:33:11.592	\N	34000.00
caf03da29f4743a163eb88742	org_eis_01	EXP-2026-0011	MAINTENANCE	Staff allowance	55000.00	UGX	\N	2026-06-05 00:00:00	CASH	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:34:36.568	\N	55000.00
c674873f7db1dbded71443ecf	org_eis_01	EXP-2026-0013	SUPPLIES	Stationery	82500.00	UGX	\N	2026-06-09 00:00:00	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-09 13:37:00.757	\N	82500.00
c42cb735d8a8999ce7244eb27	org_eis_01	EXP-2026-0014	OTHER	Transport to supplier	407650.00	UGX	\N	2026-06-09 00:00:00	CASH	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-09 13:54:17.02	\N	407650.00
ca91850a95251736feda8f105	org_eis_01	EXP-2026-0001	SALARIES	Delivery fees	250000.00	UGX	\N	2026-06-05 00:00:00	CASH	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:23:54.598	\N	250000.00
cf8f31a6bc17b23e034008180	org_eis_01	EXP-2026-0004	OTHER	Shop rent	35000.00	UGX	\N	2026-06-04 00:00:00	CASH	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:27:36.563	\N	35000.00
cbbf1f910e020f96738e70b38	org_eis_01	EXP-2026-0005	OTHER	Internet bundle	32000.00	UGX	\N	2026-06-04 00:00:00	CASH	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:28:37.018	\N	32000.00
c468caa9587a6a625d658bd19	org_eis_01	EXP-2026-0009	MARKETING	Generator fuel	25000.00	UGX	\N	2026-06-02 00:00:00	MOBILE_MONEY	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:32:24.441	\N	25000.00
c02f61c58d3e90998aa187740	org_eis_01	EXP-2026-0012	MAINTENANCE	Staff lunch	22500.00	UGX	\N	2026-06-09 00:00:00	CASH	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-09 13:30:37.877	\N	22500.00
\.


--
-- Data for Name: ExpensePayment; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ExpensePayment" (id, "orgId", "expenseId", currency, amount, method, reference, "paidAt", note, "createdById", "createdAt") FROM stdin;
\.


--
-- Data for Name: FieldVisit; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."FieldVisit" (id, "orgId", "branchId", "jobId", "assignedToId", "scheduledById", type, status, "scheduledAt", "startedAt", "arrivedAt", "completedAt", address, "gpsLat", "gpsLng", "contactName", "contactPhone", notes, "outcomeNotes", "signoffName", "signoffAt", "createdAt", "updatedAt") FROM stdin;
cbefba3f716d649f027907422	org_eis_01	\N	cf839db607be00f3a4729e134	c13e3c478ba3b2e65b32c4b63	c2fc583a2caf72b9c98439bf1	ASSESSMENT	COMPLETED	2026-05-28 20:08:00	2026-05-28 20:10:12.924	\N	2026-05-28 20:11:16.428	Plot 1, Kampala	\N	\N	Contact 1	+256700000097	Check two computers on site	Both computers updated and working	Signoff 1	2026-05-28 20:11:16.428	2026-05-28 20:09:14.615	2026-05-28 20:11:16.429
\.


--
-- Data for Name: FileAsset; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."FileAsset" (id, "orgId", "ownerType", "ownerId", url, "storageKey", "fileName", "mimeType", "sizeBytes", label, visibility, "uploadedById", "deletedAt", "createdAt") FROM stdin;
\.


--
-- Data for Name: FxReferenceRate; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."FxReferenceRate" (id, base, quote, rate, source, "fetchedAt") FROM stdin;
\.


--
-- Data for Name: GoodsReceived; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."GoodsReceived" (id, "orgId", "grnNumber", status, "supplierId", "poId", "locationId", "receivedAt", note, "createdById", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: GoodsReceivedItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."GoodsReceivedItem" (id, "grnId", "poItemId", "partId", description, quantity, "unitCost", "createdAt") FROM stdin;
\.


--
-- Data for Name: InboundMessage; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."InboundMessage" (id, wamid, "from", body, "mediaType", "mediaId", "mediaCaption", "timestamp", "clientId", "jobId", "orgId", "isRead", "readAt", "createdAt") FROM stdin;
\.


--
-- Data for Name: InventoryCategory; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."InventoryCategory" (id, "orgId", name, "parentId", "isActive", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Invoice; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Invoice" (id, "orgId", "jobId", "clientId", "invoiceType", subject, "dueDate", "invoiceNumber", currency, "exchangeRateToBase", status, "issuedAt", "totalAmount", "paidAmount", "paidAt", notes, "createdAt", "updatedAt") FROM stdin;
c1f0f78d5626fbf0d77fb26d6	org_eis_01	cbe96860538298d0b6ad5b571	ce3fd2c8e53821a8b48f02508	REPAIR	\N	\N	INV-EIS-5/2026/0016	UGX	\N	PAID	2026-05-29 20:28:51.323	247000.00	247000.00	2026-06-01 13:15:15.179	\N	2026-05-29 20:28:51.441	2026-06-01 13:15:15.181
c2b0d58ecd2ab20138f15f359	org_eis_01	c819913863ac795d96f7dfb89	c38f4c5765b0eb8d7ea354dc8	REPAIR	\N	\N	INV-EIS-5/2026/0017	UGX	\N	PAID	2026-05-29 20:37:10.852	138000.00	138000.00	2026-06-01 13:14:40.762	\N	2026-05-29 20:37:11.029	2026-06-01 13:14:40.763
ccc40e6c30f119969ce65c650	org_eis_01	cf5eed4944d598f97e3f45564	c9f7fcb3a347632e0a9c38dbd	REPAIR	\N	\N	INV-EIS-6/2026/0005	UGX	\N	PAID	2026-06-01 13:17:46.154	1069500.00	1069500.00	2026-06-01 13:17:46.504	\N	2026-06-01 13:17:46.24	2026-06-01 13:17:46.505
cb7b3aa0cf1e66b6c4a0969b1	org_eis_01	c26449d2191b6ba811201f3fa	cedf12c4efee30a4fdd530b9d	REPAIR	\N	\N	INV-EIS-6/2026/0009	UGX	\N	PAID	2026-06-01 13:18:27.66	247500.00	247500.00	2026-08-06 20:22:10.7	\N	2026-06-01 13:18:28.449	2026-08-06 20:22:10.701
cceff0c3fb546685334095c1e	org_eis_01	c6b287153916ca0c12040fdf7	cec8dbeea62ab017e7237b219	REPAIR	\N	\N	INV-EIS-6/2026/0022	UGX	\N	PAID	2026-06-02 15:41:58.869	308000.00	308000.00	2026-06-03 09:42:04.801	\N	2026-06-02 15:41:58.994	2026-06-03 09:42:04.802
c948307d53d8e8db3140f04a6	org_eis_01	c1f4a4caf9b1a705388b44e81	cfde142d7325237e8fe128785	REPAIR	\N	\N	INV-EIS-6/2026/0020	UGX	\N	PAID	2026-06-03 05:25:52.172	345000.00	345000.00	2026-06-03 05:25:52.575	\N	2026-06-03 05:25:52.252	2026-06-03 05:25:52.576
c1050f82373dc48e5eb48c033	org_eis_01	c3cb6c056afd1601eb8f8df76	c1a5923bc189deb4083a9d52e	REPAIR	\N	\N	INV-EIS-6/2026/0021	UGX	\N	PAID	2026-06-03 05:27:41.727	1815000.00	1815000.00	2026-06-03 05:27:42.137	\N	2026-06-03 05:27:41.808	2026-06-03 05:27:42.138
cffefed26910ff0e12c7dd6f7	org_eis_01	c1f16e6f55294435cb8da2654	c2966a57c6b5cddf6d5295afe	REPAIR	\N	\N	INV-EIS-6/2026/0002	UGX	\N	PAID	2026-06-03 05:28:25.526	337500.00	337500.00	2026-06-03 05:28:25.848	\N	2026-06-03 05:28:25.593	2026-06-03 05:28:25.849
c6dcafa8cb4c307af1aa4a3fa	org_eis_01	c6d63a0e35ad41dcbf1fdb21d	cd7c5fa577dd14348ee474a6a	REPAIR	\N	\N	INV-EIS-6/2026/0018	UGX	\N	PAID	2026-06-03 05:30:43.45	255000.00	255000.00	2026-06-03 05:30:43.794	\N	2026-06-03 05:30:43.528	2026-06-03 05:30:43.795
c708c02b3ec9c9872efb201cd	org_eis_01	ccde22bc80bf04e726e82ffd4	cd9a749766011fa9512c3e83e	REPAIR	\N	\N	INV-EIS-6/2026/0007	UGX	\N	PAID	2026-06-03 05:31:24.682	132000.00	132000.00	2026-06-03 05:31:25.816	\N	2026-06-03 05:31:24.757	2026-06-03 05:31:25.817
cd87bc06415e10049fbdcba3d	org_eis_01	c1ebbb294296aff6c690009ac	c5723f45fd87773bece643938	REPAIR	\N	\N	INV-EIS-6/2026/0006	UGX	\N	ISSUED	2026-06-24 14:23:06.63	412500.00	412500.00	2026-06-03 05:34:01.162	\N	2026-06-03 05:34:00.82	2026-06-24 14:23:06.788
ccdfc7bdd9bb1047a42051d50	org_eis_01	ceba9351c657cb47261d8d3b1	c3784725122ae941dfd869774	REPAIR	\N	\N	INV-EIS-6/2026/0023	UGX	\N	PAID	2026-06-03 05:34:46.939	255000.00	255000.00	2026-06-03 05:34:47.31	\N	2026-06-03 05:34:47.007	2026-06-03 05:34:47.311
c42000fefc2ccb69bd92a1661	org_eis_01	cbba3e85057f1e9fb140c624b	ce2dbdbe4a956233e5b56d41e	REPAIR	\N	\N	INV-EIS-6/2026/0014	UGX	\N	PAID	2026-06-03 05:36:22.027	35000.00	35000.00	2026-06-03 05:36:22.372	\N	2026-06-03 05:36:22.101	2026-06-03 05:36:22.373
c4f6d9f4e0a1b3e5913c945ae	org_eis_01	ccb27109565e20f16805ab42c	c5caf6268a1326983baa97dfc	REPAIR	\N	\N	INV-EIS-6/2026/0011	UGX	\N	PAID	2026-06-03 05:36:59.768	209000.00	209000.00	2026-06-03 05:37:00.093	\N	2026-06-03 05:36:59.835	2026-06-03 05:37:00.094
cf84a8fc15b1fdbc995537078	org_eis_01	c9c2bf77857d1174dba31acd1	c0ccbd330d03fadbde7a6b711	REPAIR	\N	\N	INV-EIS-6/2026/0010	UGX	\N	PAID	2026-06-03 05:37:42.605	139500.00	139500.00	2026-06-03 10:14:38.507	\N	2026-06-03 05:37:42.67	2026-06-03 10:14:38.508
cc9d2c589a854b699741e6978	org_eis_01	c249f4eb2aace59f19dd6a91a	c70b50c96a0aec4d097e869e7	REPAIR	\N	\N	INV-EIS-6/2026/0008	UGX	\N	PAID	2026-06-03 05:38:34.246	82500.00	82500.00	2026-06-03 05:38:34.61	\N	2026-06-03 05:38:34.325	2026-06-03 05:38:34.611
cc3f66c60ffc3fbae7fdf7437	org_eis_01	cdeed7b918e74a7de68f7e140	c341a4a900a2748b5b704c0da	REPAIR	\N	\N	INV-EIS-6/2026/0015	UGX	\N	PAID	2026-06-03 05:39:39.894	507500.00	507500.00	2026-06-03 05:39:40.286	\N	2026-06-03 05:39:39.961	2026-06-03 05:39:40.287
c043110498382325a507be4c9	org_eis_01	c96c74d8bae75594035429203	c28da01329ba212472103b99d	REPAIR	\N	\N	INV-EIS-6/2026/0001	UGX	\N	PAID	2026-06-03 05:41:32.337	97500.00	97500.00	2026-06-03 05:41:32.858	\N	2026-06-03 05:41:32.606	2026-06-03 05:41:32.859
c3038273f42cf8a728864ed6a	org_eis_01	c49b862281979cf17b5c17532	ce241b88b6f2412c386929b4c	REPAIR	\N	\N	INV-EIS-6/2026/0004	UGX	\N	PAID	2026-06-03 05:51:13.148	297000.00	297000.00	2026-06-03 05:51:13.484	\N	2026-06-03 05:51:13.216	2026-06-03 05:51:13.485
c6a62cf21b181a2d965eb8a3f	org_eis_01	c151a23a8aa98850ea7eac9e9	c2f12d47c958388e044123458	REPAIR	\N	\N	INV-EIS-5/2026/0015	UGX	\N	PAID	2026-05-15 04:56:20.362	138000.00	138000.00	2026-06-03 09:41:16.633	\N	2026-06-03 09:41:16.348	2026-06-03 09:41:16.634
c7d6a4c529472c00cab449320	org_eis_01	cda0e9d8bc83c2b8bde6046b9	caa380a9f2fa509cb20443810	REPAIR	\N	\N	INV-EIS-6/2026/0012	UGX	\N	PAID	2026-06-03 09:42:56.866	192000.00	192000.00	2026-06-03 09:42:57.205	\N	2026-06-03 09:42:56.935	2026-06-03 09:42:57.206
c9c0a8f976df11d7e4df0ea4e	org_eis_01	c68c75093be6f3a8f5af89839	c76ce8e9d6fd58f1993eeabf8	REPAIR	\N	\N	INV-2026-0001	UGX	\N	PAID	2026-06-05 15:12:28.859	624000.00	624000.00	2026-06-05 15:12:29.592	\N	2026-06-05 15:12:29.232	2026-06-05 15:12:29.593
c46a350155ad5638f2f3f92ef	org_eis_01	c3a5f439f887bc4b350b9e192	c62d84e1fef84e171ee677f3d	REPAIR	\N	\N	INV-EIS-6/2026/0019	UGX	\N	PAID	2026-06-05 15:13:38.597	279000.00	279000.00	2026-06-05 15:13:39.156	\N	2026-06-05 15:13:38.791	2026-06-05 15:13:39.157
cb25f5b6d2772962ea1e6a9c7	org_eis_01	c84ee175779f0934d8430b7f4	c2f12d47c958388e044123458	REPAIR	\N	\N	INV-2026-0002	UGX	\N	PAID	2026-06-05 16:02:30.038	620000.00	620000.00	2026-06-05 16:02:30.797	\N	2026-06-05 16:02:30.422	2026-06-05 16:02:30.798
c75ac0b792fa65368c7503b25	org_eis_01	c73043612c4439b1080e380b7	ca4ec69aa8db1264abf655897	REPAIR	\N	\N	INV-EIS-6/2026/0025	UGX	\N	PAID	2026-06-05 16:03:40.485	511500.00	511500.00	2026-06-05 16:03:41.269	\N	2026-06-05 16:03:40.816	2026-06-05 16:03:41.27
cf9a8167bf4c41257d209b384	org_eis_01	cbba33ef1d8bf1202cda7284f	ca4ec69aa8db1264abf655897	REPAIR	\N	\N	INV-EIS-6/2026/0024	UGX	\N	PAID	2026-06-05 16:04:28.154	816000.00	816000.00	2026-06-05 16:04:28.901	\N	2026-06-05 16:04:28.421	2026-06-05 16:04:28.902
cc6be95e285d4fd66f77d4126	org_eis_01	c2a6d8b48d681c931af8ace9a	cd9a749766011fa9512c3e83e	REPAIR	\N	\N	INV-2026-0003	UGX	\N	PAID	2026-06-05 16:05:01.427	97500.00	97500.00	2026-06-05 16:05:02.243	\N	2026-06-05 16:05:01.841	2026-06-05 16:05:02.244
c692bca00772de10da28b4408	org_eis_01	cf648f037959028291eb52353	cf2e593be8d486d4b7383a321	REPAIR	\N	\N	INV-2026-0004	UGX	\N	PAID	2026-06-05 16:05:44.858	812500.00	812500.00	2026-06-05 16:05:45.66	\N	2026-06-05 16:05:45.22	2026-06-05 16:05:45.661
c97c739b4e7cf6303f7ce119b	org_eis_01	cef1696c7751657f05893f245	c230c2eac444a57fb131025ac	REPAIR	\N	\N	INV-2026-0005	UGX	\N	PAID	2026-06-05 16:07:42.837	240000.00	240000.00	2026-06-05 16:07:43.612	\N	2026-06-05 16:07:43.189	2026-06-05 16:07:43.613
c813aba65595ab72f09c3adf8	org_eis_01	cf5dfa7f4db41976260d29d09	c990b81d65825ddbeb2f83cc1	REPAIR	\N	\N	INV-2026-0006	UGX	\N	PAID	2026-06-05 16:08:24.054	1204000.00	1204000.00	2026-06-05 16:08:24.881	\N	2026-06-05 16:08:24.509	2026-06-05 16:08:24.882
c991452b139cda18072b2e163	org_eis_01	cb1ecc3afcc6dfdf84cf068fe	c9174907d5308655b11c8335d	REPAIR	\N	\N	INV-2026-0007	UGX	\N	PAID	2026-06-05 16:08:58.824	306000.00	306000.00	2026-06-05 16:08:59.469	\N	2026-06-05 16:08:59.13	2026-06-05 16:08:59.47
c9a168caa69b513c6977b34ff	org_eis_01	c326e2ef35621e4abf16c9ef0	c59022521c86e7a678368848c	REPAIR	\N	\N	INV-EIS-6/2026/0017	UGX	\N	PAID	2026-06-05 16:09:30.643	480000.00	480000.00	2026-06-05 16:09:31.234	\N	2026-06-05 16:09:30.851	2026-06-05 16:09:31.235
cfca949c8dde5ead741ec6060	org_eis_01	cc14c4cb81533bb8462388bf3	cfd4af66199684af8c2c17aa8	REPAIR	\N	\N	INV-2026-0008	UGX	\N	PAID	2026-06-05 16:09:58.83	35000.00	35000.00	2026-06-05 16:09:59.805	\N	2026-06-05 16:09:59.169	2026-06-05 16:09:59.806
ca36089c2683223ded7455d66	org_eis_01	c3bbc3eca79e29864b4a17530	c05ad596fc96557d831bec402	REPAIR	\N	\N	INV-2026-0009	UGX	\N	PAID	2026-06-06 13:27:04.904	286000.00	286000.00	2026-06-06 13:27:05.66	\N	2026-06-06 13:27:05.282	2026-06-06 13:27:05.661
c809573d5768506d3a6a4ccaf	org_eis_01	c725285ca9e4b0cc390276d23	cd630c610dd7ae944d0a1dfb9	REPAIR	\N	\N	INV-2026-0010	UGX	\N	PAID	2026-06-08 15:02:13.392	344000.00	344000.00	2026-06-08 15:02:14.329	\N	2026-06-08 15:02:13.915	2026-06-08 15:02:14.33
cf78e0676b839c0cec0ca3666	org_eis_01	c5f19eebf03039ca4ff2dfa72	c113cad1fda371b3afdd30713	REPAIR	\N	\N	INV-2026-0011	UGX	\N	PAID	2026-06-09 10:15:10.55	742500.00	742500.00	2026-06-09 10:15:11.482	\N	2026-06-09 10:15:11.08	2026-06-09 10:15:11.483
c361bb4dab9eef1aefc3343f1	org_eis_01	\N	c1e21778cb63fc1759fcfe53c	MERCHANDISE	Printer ink black	\N	INV-2026-0012	UGX	\N	PAID	2026-06-09 13:49:19.514	420000.00	420000.00	2026-06-09 13:50:12.173	\N	2026-06-09 13:49:19.514	2026-06-09 13:50:14.639
c137d0864be5f94eeca247014	org_eis_01	cd14084318015d37155e06348	c0a21558ee577d62e64fb7ce7	REPAIR	\N	\N	INV-2026-0013	UGX	\N	PAID	2026-06-12 15:03:09.511	652500.00	652500.00	2026-06-12 15:03:11.167	\N	2026-06-12 15:03:10.029	2026-06-12 15:03:11.169
c062d7878b33bb10995cfb951	org_eis_01	c1e798cac3e47a3a6afd2d4b9	c62595690ea304ba2a1b3ecc0	REPAIR	\N	\N	INV-EIS-6/2026/0016	UGX	\N	PAID	2026-06-13 14:43:56.925	232500.00	232500.00	2026-06-13 14:43:57.588	\N	2026-06-13 14:43:57.257	2026-06-13 14:43:57.589
c9efd1952804c3dcdc84651ca	org_eis_01	c748356d2b181b36e01f00ddb	c7bd5d3a57b68feca8c3b5c3e	REPAIR	\N	\N	INV-2026-0014	UGX	\N	PAID	2026-06-17 10:23:24.032	1140000.00	1140000.00	2026-06-17 10:23:25.078	\N	2026-06-17 10:23:24.65	2026-06-17 10:23:25.079
cc466ad00a03c064327b7bdb1	org_eis_01	\N	c98fd75dd3d2ff2fcdab83cc5	SERVICE	SSD 256GB	2026-07-24 00:00:00	INV-2026-0015	UGX	\N	PAID	2026-06-24 10:53:18.92	499500.00	499500.00	2026-08-18 18:47:12.897	\N	2026-06-24 10:53:18.92	2026-08-18 18:47:12.898
c06735e230875284ac833b58b	org_eis_01	c4e58c6495f923b5d43f9a987	c2530da55633b84c7b190d65c	REPAIR	\N	\N	INV-2026-0016	UGX	\N	PAID	2026-06-24 10:55:35.73	90000.00	90000.00	2026-07-08 08:20:10.767	\N	2026-06-24 10:55:26.232	2026-07-08 08:20:10.768
c9325ebf7726f78b3eec01fa9	org_eis_01	c6a82093dd313b2cc735faa76	c069990a8b2064dc890482c14	REPAIR	\N	\N	INV-2026-0017	UGX	\N	PAID	2026-06-25 14:08:40.318	208000.00	208000.00	2026-06-25 14:53:51.595	\N	2026-06-25 14:08:28.887	2026-06-25 14:53:51.596
c3e070e11ebaf92cfb1d46f5e	org_eis_01	cfd2060f5022a63f90d7a85d7	c069990a8b2064dc890482c14	REPAIR	\N	\N	INV-2026-0018	UGX	\N	PAID	2026-06-25 14:55:32.448	594000.00	594000.00	2026-06-25 14:55:33.279	\N	2026-06-25 14:55:32.853	2026-06-25 14:55:33.28
c46ae77a33fc41666fd974347	org_eis_01	ca8ee1cd59adb6e0d995f692a	c2f6c0194da479d9e0520fa41	REPAIR	\N	\N	INV-2026-0019	UGX	\N	PAID	2026-06-27 15:56:59.202	87500.00	87500.00	2026-06-27 15:57:00.191	\N	2026-06-27 15:56:59.764	2026-06-27 15:57:00.192
cb13d4b7891c2bdc63470ea06	org_eis_01	cb2b629403bb6536445a38e6b	c3070145d083894b2a91968f1	REPAIR	\N	\N	INV-EIS-7/2026/0021	UGX	\N	PAID	2026-07-03 15:06:39.725	240000.00	240000.00	2026-07-03 15:06:40.577	\N	2026-07-03 15:06:40.078	2026-07-03 15:06:40.578
cd15144415ed69a961525a2a9	org_eis_01	c8fd2f17bb0abc3e98c138a55	c32bf6abd68e18bfa63633761	REPAIR	\N	\N	INV-EIS-7/2026/0022	UGX	\N	PAID	2026-07-03 15:26:03.506	441000.00	441000.00	2026-07-03 15:26:05.712	\N	2026-07-03 15:26:04.321	2026-07-03 15:26:05.713
c607fd69a27f7ce2870959b5a	org_eis_01	\N	ccd58cb08bcbce2dd6764a6c0	MERCHANDISE	Refurbished laptop i7 16/512	2026-07-04 00:00:00	INV-2026-0020	UGX	\N	ISSUED	2026-07-04 09:32:12.467	199500.00	0.00	\N	\N	2026-07-04 09:32:12.467	2026-07-04 09:32:12.467
c26808bbd6dc3850cc0ae0dc7	org_eis_01	ca3b838179bb88dc8cca1166e	ce1d00b8d9550ccdd07633df5	REPAIR	\N	\N	INV-EIS-7/2026/0018	UGX	\N	PAID	2026-07-08 08:17:02.075	632500.00	632500.00	2026-07-08 08:17:03.122	\N	2026-07-08 08:17:02.582	2026-07-08 08:17:03.123
cb9b9296d088557acfd6c5e3a	org_eis_01	ccd1a7b179e2ca0a71014cc36	c22183e0edf6313ab8f35ed3c	REPAIR	\N	\N	INV-EIS-7/2026/0017	UGX	\N	PAID	2026-07-08 08:18:43.412	280000.00	280000.00	2026-07-08 08:18:44.37	\N	2026-07-08 08:18:43.8	2026-07-08 08:18:44.371
c8488c8b2365c017db7a53eb2	org_eis_01	cae092dc1ca1c2018e48af197	c2530da55633b84c7b190d65c	REPAIR	\N	\N	INV-EIS-7/2026/0010	UGX	\N	PAID	2026-07-08 08:19:42.218	306000.00	306000.00	2026-07-08 08:19:43.042	\N	2026-07-08 08:19:42.604	2026-07-08 08:19:43.043
c7880c0a39d5e40200246de71	org_eis_01	cbd8ec1d246674149b4bebf8d	c2530da55633b84c7b190d65c	REPAIR	\N	\N	INV-EIS-5/2026/0007	UGX	\N	PAID	2026-05-05 14:45:37.356	286000.00	286000.00	2026-07-08 08:25:15.024	\N	2026-07-08 08:25:14.681	2026-07-08 08:25:15.025
c6bda028689ff996e7b6b13e0	org_eis_01	cdc7a5f11c8a58709d76a65cf	c35ff2999e0eaa9b64feae13b	REPAIR	\N	\N	INV-EIS-7/2026/0024	UGX	\N	PAID	2026-07-08 10:56:47.004	810000.00	810000.00	2026-07-08 10:56:47.939	\N	2026-07-08 10:56:47.443	2026-07-08 10:56:47.94
c797f53feafbd79101fdd63c5	org_eis_01	ce226af6e751f4136d4f9915e	ca089d0f188e585adf4cfb6c7	REPAIR	\N	\N	INV-EIS-7/2026/0023	UGX	\N	PAID	2026-07-08 11:04:35.95	42500.00	42500.00	2026-07-08 11:04:37.069	\N	2026-07-08 11:04:36.413	2026-07-08 11:04:37.07
c6d995035b10e5a6e60688018	org_eis_01	\N	cd04eef706390b63ab6c15d36	SERVICE	Hard drive 1TB	\N	INV-2026-0021	UGX	\N	ISSUED	2026-07-09 08:43:21.811	450000.00	0.00	\N	\N	2026-07-09 08:43:21.811	2026-07-09 08:43:21.811
cde55689721ab251f44a3e880	org_eis_01	\N	cd04eef706390b63ab6c15d36	SERVICE	Mini PC i5 8/512	2026-07-09 00:00:00	INV-2026-0022	UGX	\N	PAID	2026-07-09 08:44:44.906	110000.00	110000.00	2026-08-18 18:45:39.266	\N	2026-07-09 08:44:44.906	2026-08-18 18:45:39.267
c1e9578f6d48a342683ef537b	org_eis_01	c6398acda28752cc2b5510dd3	cfd9685d4206a5379aa621286	REPAIR	\N	\N	INV-EIS-7/2026/0026	UGX	\N	ISSUED	2026-07-13 08:39:24.674	318600.00	0.00	\N	\N	2026-07-13 08:31:40.662	2026-07-13 08:39:24.825
c2bfaa8712492f502d5cf0065	org_eis_01	c36edeb8ee8d1354cccc34eb3	c28da01329ba212472103b99d	REPAIR	\N	\N	INV-EIS-7/2026/0031	UGX	\N	PAID	2026-07-15 12:24:39.438	126000.00	126000.00	2026-07-15 12:24:40.224	\N	2026-07-15 12:24:39.81	2026-07-15 12:24:40.225
c69e3edff18f2a09f6448e029	org_eis_01	cd5839fbe717e0809b04ea79d	cfd9685d4206a5379aa621286	REPAIR	\N	\N	INV-EIS-7/2026/0028	UGX	\N	ISSUED	2026-07-15 14:08:40.54	582000.00	0.00	\N	\N	2026-07-15 14:08:40.695	2026-07-15 14:08:40.695
c3a28661950d06d41a97c3fb9	org_eis_01	c80a10da6cea843a237b6e844	cc0ab3a212ce59b589a87e0a3	REPAIR	\N	\N	INV-EIS-7/2026/0032	UGX	\N	ISSUED	2026-08-12 13:44:52.679	270000.00	270000.00	2026-08-12 13:44:06.581	\N	2026-07-30 12:36:23.963	2026-08-12 13:44:52.813
cc00896574800e9cdaad5e233	org_eis_01	cfe9160509e52224264f18bd5	c06037c9528391a68477be700	REPAIR	\N	\N	INV-EIS-7/2026/0037	UGX	\N	PAID	2026-07-30 12:57:35.762	145000.00	145000.00	2026-08-02 22:14:54.354	\N	2026-07-30 12:57:36.085	2026-08-02 22:14:54.355
c2f507f965c58dc356931a662	org_eis_01	c964ce74e694790bdf8e17ddc	c2530da55633b84c7b190d65c	REPAIR	\N	\N	INV-EIS-8/2026/0025	UGX	\N	PAID	2026-08-02 09:59:29.603	225000.00	225000.00	2026-09-07 12:16:57.79	\N	2026-08-02 09:59:29.76	2026-09-07 12:16:57.791
cb01f49fdd70f30ccf4d7f672	org_eis_01	c119f198ea1cbc26ca2da7f46	cfd9685d4206a5379aa621286	REPAIR	\N	\N	INV-EIS-8/2026/0027	UGX	\N	ISSUED	2026-08-04 21:13:05.061	212500.00	0.00	\N	\N	2026-08-04 21:13:05.233	2026-08-04 21:13:05.233
cc9278f5f0ff46a1485d5b801	org_eis_01	c4959fdd7db328005c4ffc3be	cfd9685d4206a5379aa621286	REPAIR	\N	\N	INV-EIS-8/2026/0039	UGX	\N	ISSUED	2026-08-05 15:21:17.52	306000.00	0.00	\N	\N	2026-08-05 15:21:17.666	2026-08-05 15:21:17.666
cc9b843b04fe021d1f5f24420	org_eis_01	c92ceb4b72faaf5c5d8c9d99f	cfd9685d4206a5379aa621286	REPAIR	\N	\N	INV-EIS-8/2026/0038	UGX	\N	ISSUED	2026-08-05 15:26:45.273	180000.00	0.00	\N	\N	2026-08-05 15:26:45.458	2026-08-05 15:26:45.458
c9c1d36932c04e15996bfc030	org_eis_01	cbdda512169510427740291f0	cfd9685d4206a5379aa621286	REPAIR	\N	\N	INV-EIS-8/2026/0036	UGX	\N	ISSUED	2026-08-05 15:35:23.875	297000.00	0.00	\N	\N	2026-08-05 15:35:24.014	2026-08-05 15:35:24.014
cfd8fd7b906bd66b6f49d30d6	org_eis_01	c541dd6fc77965dc63d0fa9dd	cfd9685d4206a5379aa621286	REPAIR	\N	\N	INV-EIS-8/2026/0035	UGX	\N	ISSUED	2026-08-05 15:41:25.358	153000.00	0.00	\N	\N	2026-08-05 15:41:25.528	2026-08-05 15:41:25.528
cbc4033ce46125752ac1b9a1f	org_eis_01	c9e2ca83eaec22aa64cd46ced	ce241b88b6f2412c386929b4c	REPAIR	\N	\N	INV-EIS-8/2026/0040	UGX	\N	PAID	2026-08-06 07:45:43.614	899750.00	899750.00	2026-08-21 07:22:19.863	\N	2026-08-06 07:45:43.772	2026-08-21 07:22:19.863
c724416cbfb9a043e5d1ef6d6	org_eis_01	\N	c1a552bdde317859771bbd1ed	SERVICE	Phone cable USB-C 1m	2026-08-06 00:00:00	EIS/INV/2026/0023	UGX	\N	VOID	2026-08-06 11:11:33.633	735000.00	0.00	\N	\N	2026-08-06 11:11:33.633	2026-08-07 16:57:35.603
ce1a6f54e12a368f2c01b5dfb	org_eis_01	\N	c1a552bdde317859771bbd1ed	SERVICE	Laptop bag 15 inch	2026-08-06 00:00:00	EIS/INV/2026/0024	UGX	\N	VOID	2026-08-06 11:11:34.625	416500.00	0.00	\N	\N	2026-08-06 11:11:34.625	2026-08-07 16:57:37.454
ca2590b091a2367d4f8d21a6f	org_eis_01	\N	c1a552bdde317859771bbd1ed	SERVICE	SSD 256GB	2026-08-06 00:00:00	EIS/INV/2026/0025	UGX	\N	VOID	2026-08-06 11:11:36.55	539000.00	0.00	\N	\N	2026-08-06 11:11:36.55	2026-08-07 16:57:38.344
c261c93ac19e4cf7cfedaad98	org_eis_01	\N	c1a552bdde317859771bbd1ed	SERVICE	SSD 512GB NVMe	2026-08-06 00:00:00	EIS/INV/2026/0026	UGX	\N	VOID	2026-08-06 11:11:37.513	637000.00	0.00	\N	\N	2026-08-06 11:11:37.513	2026-08-07 16:57:39.302
c6e487887df996a540548a9cf	org_eis_01	\N	c1a552bdde317859771bbd1ed	SERVICE	Webcam 1080p	2026-08-06 00:00:00	EIS/INV/2026/0027	UGX	\N	VOID	2026-08-06 11:11:38.548	637000.00	0.00	\N	\N	2026-08-06 11:11:38.548	2026-08-07 16:57:40.159
c00be930c45ca9913fd58b3a7	org_eis_01	\N	c1a552bdde317859771bbd1ed	SERVICE	Desktop tower i3 8/256	2026-08-06 00:00:00	EIS/INV/2026/0028	UGX	\N	VOID	2026-08-06 11:11:39.494	539000.00	0.00	\N	\N	2026-08-06 11:11:39.494	2026-08-07 16:57:40.899
cdc2444d7db9f5ac54211f35f	org_eis_01	\N	c1a552bdde317859771bbd1ed	SERVICE	Refurbished laptop i7 16/512	2026-08-06 00:00:00	EIS/INV/2026/0029	UGX	\N	VOID	2026-08-06 11:11:40.349	661500.00	0.00	\N	\N	2026-08-06 11:11:40.349	2026-08-07 16:57:41.624
c359bda5981dde82a518f127f	org_eis_01	\N	c1a552bdde317859771bbd1ed	SERVICE	Laptop charger 65W Type-C	2026-08-06 00:00:00	EIS/INV/2026/0030	UGX	\N	VOID	2026-08-06 11:11:41.273	882000.00	0.00	\N	\N	2026-08-06 11:11:41.273	2026-08-07 16:57:43.337
c494da3c5bad4af5d04eec424	org_eis_01	\N	c1a552bdde317859771bbd1ed	SERVICE	Laptop charger 65W Type-C	2026-08-06 00:00:00	EIS/INV/2026/0031	UGX	\N	VOID	2026-08-06 11:11:42.988	612500.00	0.00	\N	\N	2026-08-06 11:11:42.988	2026-08-07 16:57:44.169
c19f1c69c10fb0346325d2db5	org_eis_01	\N	c1a552bdde317859771bbd1ed	SERVICE	Phone screen OLED	2026-08-06 00:00:00	EIS/INV/2026/0032	UGX	\N	VOID	2026-08-06 11:12:03.166	441000.00	0.00	\N	\N	2026-08-06 11:12:03.166	2026-08-07 16:57:44.912
c85a3db5e19d39c5743999266	org_eis_01	\N	c1a552bdde317859771bbd1ed	SERVICE	Memory 16GB DDR4	2026-08-06 00:00:00	EIS/INV/2026/0033	UGX	\N	ISSUED	2026-08-06 11:12:04.549	710500.00	435000.00	\N	\N	2026-08-06 11:12:04.549	2026-08-06 11:14:47.764
c91830d5e52a6b927c81a9d29	org_eis_01	\N	c4df65692bec458a0680bdc5e	MERCHANDISE	USB keyboard	\N	EIS/INV/2026/0034	UGX	\N	PAID	2026-08-07 00:00:00	2382.00	2382.00	2026-08-07 16:40:41.529	\N	2026-08-07 16:36:35.39	2026-08-07 16:40:41.53
cd0a2697fa7b0ee977c9e0380	org_eis_01	\N	c4df65692bec458a0680bdc5e	SERVICE	SSD 512GB NVMe	\N	EIS/INV/2026/0035	UGX	\N	VOID	2026-08-07 00:00:00	2811.00	0.00	\N	\N	2026-08-07 16:38:57.565	2026-08-07 16:41:20.232
c604ada13a106e5425c657152	org_eis_01	\N	c4df65692bec458a0680bdc5e	MERCHANDISE	Memory 8GB DDR4	\N	EIS/INV/2026/0036	UGX	\N	PAID	2026-08-07 00:00:00	2811.00	2811.00	2026-08-18 18:47:42.426	\N	2026-08-07 16:39:30.906	2026-08-18 18:47:42.426
c086bd648e6183ee6dd62c87a	org_eis_01	c67cc83fd5a09abac242d3c08	ce5df2a3f87857fbf41ccd8d9	REPAIR	\N	\N	EIS/INV/2026/0041	UGX	\N	PAID	2026-08-10 13:09:45.805	638000.00	638000.00	2026-08-12 13:46:26.653	\N	2026-08-10 13:09:45.95	2026-08-12 13:46:26.654
cd6864db7bfafbc28e3bb2fc7	org_eis_01	c9c3706f32738cb05caa0e252	cfd9685d4206a5379aa621286	REPAIR	\N	\N	INV-EI-2026-0030	UGX	\N	ISSUED	2026-08-12 20:31:52.454	1296000.00	0.00	\N	\N	2026-08-12 20:31:52.581	2026-08-12 20:31:52.581
c401451063561ada960a02a30	org_eis_01	c1e7c748bb76ad8fe1e425b91	cfd9685d4206a5379aa621286	REPAIR	\N	\N	EIS/INV/2026/0042	UGX	\N	ISSUED	2026-08-13 13:27:49.909	671500.00	0.00	\N	\N	2026-08-13 13:27:37.652	2026-08-25 00:19:03.628
c6a2d5a2954c61bf1c38b3348	org_eis_01	\N	c35ff2999e0eaa9b64feae13b	MERCHANDISE	SSD 512GB NVMe	2026-08-31 00:00:00	EIS/INV/2026/0037	UGX	\N	ISSUED	2026-08-17 00:00:00	27000.00	0.00	\N	\N	2026-08-18 18:42:15.535	2026-08-18 18:42:15.535
c568bdcee50edbdf64c3529eb	org_eis_01	\N	ce433885a78a8a19de05e4617	SERVICE	Invoice from quotation QT-2026-0003	2026-08-11 00:00:00	EIS/INV/2026/0038	UGX	\N	VOID	2026-07-10 00:00:00	15295000.00	0.00	\N	Converted from quotation QT-2026-0003	2026-08-21 07:24:10.399	2026-08-28 12:03:06.378
ccac42b897a2821fa4d09d821	org_eis_01	\N	c64ba0c0fffbdd68ac154d021	SERVICE	Invoice from quotation QT-2026-0002	2026-08-09 00:00:00	EIS/INV/2026/0039	UGX	\N	PAID	2026-07-10 00:00:00	39600000.00	39600000.00	2026-08-21 07:42:59.561	Converted from quotation QT-2026-0002	2026-08-21 07:38:14.524	2026-08-21 07:42:59.562
c0746dc7a0caf3ad2b647f8b9	org_eis_01	\N	cba0c415381c45432cbfe5cac	SERVICE	USB hub 7 in 1	\N	EIS/INV/2026/0040	UGX	\N	ISSUED	2026-08-24 00:00:00	292500.00	0.00	\N	\N	2026-08-24 08:43:54.122	2026-08-30 07:57:50.503
c413cd9c70763802462c042b6	org_eis_01	cfa860bbd94ca0a9a7df8d514	c1338003d0e8745df6354f5c2	REPAIR	\N	\N	EIS/INV/2026/0048	UGX	\N	PAID	2026-08-25 15:43:13.469	62000.00	62000.00	2026-08-25 15:43:41.399	\N	2026-08-25 15:43:13.603	2026-08-25 15:43:41.4
cb7be7894cdbcf28cdebfb472	org_eis_01	c2db7076e2f9cebc07a75c724	c72dcb9e9502612b58e4c4590	REPAIR	\N	\N	EIS/INV/2026/0043	UGX	\N	ISSUED	2026-08-25 15:47:38.597	232500.00	155000.00	\N	\N	2026-08-25 15:47:17.513	2026-08-25 15:47:38.73
c49592c31f32c812663492f84	org_eis_01	c2b22b4f5d39d61e6efbfa621	c2bdd2ed47fa5020a4453e424	REPAIR	\N	\N	EIS/INV/2026/0046	UGX	\N	PAID	2026-08-25 15:55:19.434	517500.00	517500.00	2026-08-30 07:58:41.38	\N	2026-08-25 15:55:19.568	2026-08-30 07:58:41.381
cd4b393f0e038422e49fe00ca	org_eis_01	c23bb3c3bb2f90f0ac5a9f317	cab0ab3b30aebe10468233636	REPAIR	\N	\N	EIS/INV/2026/0044	UGX	\N	PAID	2026-08-25 16:01:22.231	165000.00	165000.00	2026-08-25 16:01:58.21	\N	2026-08-25 16:01:22.376	2026-08-25 16:01:58.211
ce4b749dbb466d000420110d4	org_eis_01	c8739fbf7205c5cad3c7ca2e7	cfd9685d4206a5379aa621286	REPAIR	\N	\N	EIS/INV/2026/0045	UGX	\N	ISSUED	2026-08-27 13:00:25.674	216000.00	0.00	\N	\N	2026-08-27 13:00:12.564	2026-08-27 13:00:25.988
c806f7fa42dd608ecd270087c	org_eis_01	c0061b1c8271158202f0a03b6	ce241b88b6f2412c386929b4c	REPAIR	\N	\N	EIS/INV/2026/0047	UGX	\N	PAID	2026-08-27 13:10:25.552	945500.00	945500.00	2026-08-27 13:10:30.207	\N	2026-08-27 13:10:27.38	2026-08-27 13:10:30.208
c18c53f830e8b74af9f93906d	org_eis_01	\N	ccc6f3c1cdabc3dd1db2ac7d4	SERVICE	Invoice from quotation EIS/QT/2026/0009	\N	EIS/INV/2026/0049	UGX	\N	PAID	2026-08-28 00:00:00	2196000.00	2196000.00	2026-08-28 17:57:25.468	Converted from quotation EIS/QT/2026/0009	2026-08-28 10:07:37.872	2026-08-28 17:57:25.469
c4c24741a32edc1f65a7a73cb	org_eis_01	c0a9cadc710b7606607d7d560	ceff9a55f2192a3e2e1955d15	REPAIR	\N	\N	EIS/INV/2026/0050	UGX	\N	PAID	2026-08-28 12:09:20.935	320000.00	320000.00	2026-08-28 12:09:38.539	\N	2026-08-28 12:09:06.786	2026-08-28 12:09:38.54
c16b77395c7cec9eda64b1508	org_eis_01	cd6c8296fb1ed40aadf13e3a1	c570aeafd4bfd51d245a55d96	REPAIR	\N	\N	EIS/INV/2026/0051	UGX	\N	ISSUED	2026-08-28 15:27:15.11	630000.00	450000.00	\N	\N	2026-08-28 15:27:17.83	2026-08-28 15:27:19.852
cb5caee08b6a6c1988a7075ed	org_eis_01	ce598141e2d1775077ec1fac0	c570aeafd4bfd51d245a55d96	REPAIR	\N	\N	EIS/INV/2026/0052	UGX	\N	ISSUED	2026-08-28 15:36:27.508	412500.00	82500.00	\N	\N	2026-08-28 15:36:30.176	2026-08-28 15:36:32.158
c966d6e3f87353470c5dcd08c	org_eis_01	\N	c2bdd2ed47fa5020a4453e424	MERCHANDISE	Router dual band	\N	EIS/INV/2026/0053	UGX	\N	PAID	2026-08-30 00:00:00	155000.00	155000.00	2026-08-30 08:02:22.153	\N	2026-08-30 08:01:05.321	2026-08-30 08:02:22.153
c905eda1e5829dfd99f7259ba	org_eis_01	\N	c3c73442d468b980a5b12c263	MERCHANDISE	Laptop keyboard UK	\N	EIS/INV/2026/0054	UGX	\N	PAID	2026-08-30 00:00:00	60000.00	60000.00	2026-08-30 08:04:00.689	\N	2026-08-30 08:03:51.238	2026-08-30 08:04:00.69
c0d912c86b560436a7507d69a	org_eis_01	c617fd978aee760a98d0a35d5	cfd9685d4206a5379aa621286	REPAIR	\N	\N	EIS/INV/2026/0055	UGX	\N	PAID	2026-09-07 12:21:35.124	174000.00	174000.00	2026-09-07 12:21:37.315	\N	2026-09-07 12:21:35.52	2026-09-07 12:21:37.316
c5875dc2ad33065f7f60683ac	org_eis_01	\N	c76da53a89e837c3b3d03de3e	MERCHANDISE	Mini PC i5 8/512	\N	EIS/INV/2026/0056	UGX	\N	PAID	2026-09-08 00:00:00	3040000.00	3040000.00	2026-09-08 10:17:41.974	\N	2026-09-08 10:17:30.244	2026-09-08 10:17:41.975
\.


--
-- Data for Name: InvoiceAttachment; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."InvoiceAttachment" (id, "orgId", "invoiceId", "fileName", "filePath", "fileSize", "mimeType", "uploadedById", "uploadedAt") FROM stdin;
\.


--
-- Data for Name: InvoiceLine; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."InvoiceLine" (id, "orgId", "invoiceId", "sourceType", "sourceId", description, quantity, "unitPrice", "discountAmount", "taxAmount", "lineTotal", "saleUomFactor", "costAtSale", "createdAt") FROM stdin;
c34976b576519646d18a92ffe	org_eis_01	cc466ad00a03c064327b7bdb1	Custom	\N	Printer ink black	1.000	162000.00	0.00	0.00	162000.00	\N	\N	2026-06-24 10:53:18.92
c1aee4f35da4b927810466faf	org_eis_01	cc466ad00a03c064327b7bdb1	Custom	\N	Memory 8GB DDR4	1.000	270000.00	0.00	0.00	270000.00	\N	\N	2026-06-24 10:53:18.92
cc215d7ff319d2cdec784dcc0	org_eis_01	cc466ad00a03c064327b7bdb1	Custom	\N	Hard drive 1TB	1.000	67500.00	0.00	0.00	67500.00	\N	\N	2026-06-24 10:53:18.92
ce4a4c7eec5a2ea6066e05cc2	org_eis_01	c607fd69a27f7ce2870959b5a	Part	c062d4c41d0dfc6b81444cc0b	Hard drive 1TB (B)	3.000	66500.00	0.00	0.00	199500.00	\N	\N	2026-07-04 09:32:12.467
c26119f533e267cd6a5504606	org_eis_01	c6d995035b10e5a6e60688018	Custom	\N	Laptop charger 65W Type-C	1.000	450000.00	0.00	0.00	450000.00	\N	\N	2026-07-09 08:43:21.811
c636b07d2ba6772d878866d38	org_eis_01	cde55689721ab251f44a3e880	Part	c6e1f6eff43044df7fea5c3ba	Router dual band (B)	1.000	110000.00	0.00	0.00	110000.00	\N	\N	2026-07-09 08:44:44.906
ce1ed68c82d415206b8ba4aaf	org_eis_01	c724416cbfb9a043e5d1ef6d6	Part	c1a5e6ac3ca4fc1802f98afd8	Laptop keyboard UK (B)	3.000	120000.00	0.00	0.00	360000.00	\N	\N	2026-08-06 11:11:33.633
c77a1be9b1600ee7f335fd875	org_eis_01	c724416cbfb9a043e5d1ef6d6	Part	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	5.000	75000.00	0.00	0.00	375000.00	\N	\N	2026-08-06 11:11:33.633
c16399f869fe947f2e4c20009	org_eis_01	ce1a6f54e12a368f2c01b5dfb	Part	c1a5e6ac3ca4fc1802f98afd8	Laptop keyboard UK (B)	3.000	68000.00	0.00	0.00	204000.00	\N	\N	2026-08-06 11:11:34.625
cf4f894103937aeb339b12071	org_eis_01	ce1a6f54e12a368f2c01b5dfb	Part	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	5.000	42500.00	0.00	0.00	212500.00	\N	\N	2026-08-06 11:11:34.625
c48a4f96ae35918fb5dc00844	org_eis_01	ca2590b091a2367d4f8d21a6f	Part	c1a5e6ac3ca4fc1802f98afd8	Laptop keyboard UK (B)	3.000	88000.00	0.00	0.00	264000.00	\N	\N	2026-08-06 11:11:36.55
c2772caf95c38e740771c6056	org_eis_01	ca2590b091a2367d4f8d21a6f	Part	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	5.000	55000.00	0.00	0.00	275000.00	\N	\N	2026-08-06 11:11:36.55
c91260705d221a70bad2b48f4	org_eis_01	c261c93ac19e4cf7cfedaad98	Part	c1a5e6ac3ca4fc1802f98afd8	Laptop keyboard UK (B)	3.000	104000.00	0.00	0.00	312000.00	\N	\N	2026-08-06 11:11:37.513
cac4362dddb2a14f57bd1f1db	org_eis_01	c261c93ac19e4cf7cfedaad98	Part	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	5.000	65000.00	0.00	0.00	325000.00	\N	\N	2026-08-06 11:11:37.513
c4c1097b4f114a91b025f772c	org_eis_01	c6e487887df996a540548a9cf	Part	c1a5e6ac3ca4fc1802f98afd8	Laptop keyboard UK (B)	3.000	104000.00	0.00	0.00	312000.00	\N	\N	2026-08-06 11:11:38.548
c87dd37c3a61917c0f4b72b73	org_eis_01	c6e487887df996a540548a9cf	Part	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	5.000	65000.00	0.00	0.00	325000.00	\N	\N	2026-08-06 11:11:38.548
c06962e9422da9cfb42ce2a76	org_eis_01	c00be930c45ca9913fd58b3a7	Part	c1a5e6ac3ca4fc1802f98afd8	Laptop keyboard UK (B)	3.000	88000.00	0.00	0.00	264000.00	\N	\N	2026-08-06 11:11:39.494
c406cec6ec3e0f94b7df99497	org_eis_01	c00be930c45ca9913fd58b3a7	Part	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	5.000	55000.00	0.00	0.00	275000.00	\N	\N	2026-08-06 11:11:39.494
c7aba8d256371dd6d1252b550	org_eis_01	cdc2444d7db9f5ac54211f35f	Part	c1a5e6ac3ca4fc1802f98afd8	Laptop keyboard UK (B)	3.000	108000.00	0.00	0.00	324000.00	\N	\N	2026-08-06 11:11:40.349
cc68f68d56a56a2340c29cd3a	org_eis_01	cdc2444d7db9f5ac54211f35f	Part	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	5.000	67500.00	0.00	0.00	337500.00	\N	\N	2026-08-06 11:11:40.349
c711fece681756825c254d183	org_eis_01	c359bda5981dde82a518f127f	Part	c1a5e6ac3ca4fc1802f98afd8	Laptop keyboard UK (B)	3.000	144000.00	0.00	0.00	432000.00	\N	\N	2026-08-06 11:11:41.273
c99b50157d4bffda777a51d8d	org_eis_01	c359bda5981dde82a518f127f	Part	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	5.000	90000.00	0.00	0.00	450000.00	\N	\N	2026-08-06 11:11:41.273
c6ba74c7b91c4275720ea4910	org_eis_01	c494da3c5bad4af5d04eec424	Part	c1a5e6ac3ca4fc1802f98afd8	Laptop keyboard UK (B)	3.000	100000.00	0.00	0.00	300000.00	\N	\N	2026-08-06 11:11:42.988
c6f395614c5749bdd429d8d79	org_eis_01	c494da3c5bad4af5d04eec424	Part	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	5.000	62500.00	0.00	0.00	312500.00	\N	\N	2026-08-06 11:11:42.988
cd6c38bbe6bc2c7f684b90ac1	org_eis_01	c19f1c69c10fb0346325d2db5	Part	c1a5e6ac3ca4fc1802f98afd8	Laptop keyboard UK (B)	3.000	72000.00	0.00	0.00	216000.00	\N	\N	2026-08-06 11:12:03.166
ca9843252737b08ca805acb48	org_eis_01	c19f1c69c10fb0346325d2db5	Part	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	5.000	45000.00	0.00	0.00	225000.00	\N	\N	2026-08-06 11:12:03.166
cc32c00aee00deedf79417aeb	org_eis_01	c85a3db5e19d39c5743999266	Part	c1a5e6ac3ca4fc1802f98afd8	Laptop keyboard UK (B)	3.000	116000.00	0.00	0.00	348000.00	\N	\N	2026-08-06 11:12:04.549
cb3553a245ba1041426296b4d	org_eis_01	c85a3db5e19d39c5743999266	Part	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	5.000	72500.00	0.00	0.00	362500.00	\N	\N	2026-08-06 11:12:04.549
cade1de6c62781afde75e9686	org_eis_01	cd0a2697fa7b0ee977c9e0380	Custom	\N	Desktop tower i3 8/256	1.000	2382.00	0.00	429.00	2382.00	\N	\N	2026-08-07 16:38:57.565
c57c58ad9a4ba0eb58c949d7c	org_eis_01	c604ada13a106e5425c657152	Custom	\N	Refurbished laptop i7 16/512	1.000	2382.00	0.00	429.00	2382.00	\N	\N	2026-08-07 16:39:30.906
c9755bdd35ba3028ea8973608	org_eis_01	c91830d5e52a6b927c81a9d29	Custom	\N	Webcam 1080p	1.000	2382.00	0.00	0.00	2382.00	\N	\N	2026-08-07 16:40:41.132
c6f210ed2163b9c80db55c627	org_eis_01	c6a2d5a2954c61bf1c38b3348	Custom	\N	Printer ink black	1.000	27000.00	0.00	0.00	27000.00	\N	\N	2026-08-18 18:42:15.535
cb33fadf30381a1e6324493ac	org_eis_01	c568bdcee50edbdf64c3529eb	Custom	\N	Laptop charger 45W small pin	10.000	1495000.00	0.00	0.00	14950000.00	\N	\N	2026-08-21 07:24:45.598
cfd89b1b00dc76ab0ffbc0e48	org_eis_01	c568bdcee50edbdf64c3529eb	Custom	\N	USB hub 7 in 1	1.000	345000.00	0.00	0.00	345000.00	\N	\N	2026-08-21 07:24:45.598
ce3e2e84512c790daab76493b	org_eis_01	ccac42b897a2821fa4d09d821	Custom	\N	Desktop tower i3 8/256	10.000	3960000.00	0.00	0.00	39600000.00	\N	\N	2026-08-21 07:38:56.168
c02f3a4cb7450d53a2f9e6517	org_eis_01	c0746dc7a0caf3ad2b647f8b9	Custom	\N	Hard drive 1TB	1.000	292500.00	0.00	0.00	292500.00	\N	\N	2026-08-24 08:43:54.122
c381a2e408fcc2f06d5fecc20	org_eis_01	c7880c0a39d5e40200246de71	Custom	\N	Repair — Dell Latitude 5420	1.000	286000.00	0.00	0.00	286000.00	\N	\N	2026-08-25 00:05:39.268
c561113aa3cfc8b57a08e9d03	org_eis_01	c6a62cf21b181a2d965eb8a3f	Custom	\N	Laptop charger 45W small pin	1.000	138000.00	0.00	0.00	138000.00	\N	\N	2026-08-25 00:05:41.217
cd3932bbe955384840ec9a84b	org_eis_01	c1f0f78d5626fbf0d77fb26d6	Custom	\N	Repair — lenovo Unknown	1.000	247000.00	0.00	0.00	247000.00	\N	\N	2026-08-25 00:05:43.13
cdb0e4e3ac3bfb4128e5c5ebd	org_eis_01	ccc40e6c30f119969ce65c650	Custom	\N	Repair — Acer Aspire 5	1.000	1069500.00	0.00	0.00	1069500.00	\N	\N	2026-08-25 00:05:47.957
c796e9ab1bca43e410b6ec54c	org_eis_01	cb7b3aa0cf1e66b6c4a0969b1	Custom	\N	Repair — HP ProBook 450 G8	1.000	247500.00	0.00	0.00	247500.00	\N	\N	2026-08-25 00:05:49.829
cb7ee3bc7de1d1de4fcc0de36	org_eis_01	cceff0c3fb546685334095c1e	Custom	\N	Repair — HP Pavilion Pavilion 15	1.000	308000.00	0.00	0.00	308000.00	\N	\N	2026-08-25 00:05:52.374
c825958cc999efb4d9ebd15ac	org_eis_01	c948307d53d8e8db3140f04a6	Custom	\N	Repair — Dell Latitude 5420	1.000	345000.00	0.00	0.00	345000.00	\N	\N	2026-08-25 00:05:54.247
c0ab486dc29de54815299d1b1	org_eis_01	c1050f82373dc48e5eb48c033	Custom	\N	Repair — Asus Asus	1.000	1815000.00	0.00	0.00	1815000.00	\N	\N	2026-08-25 00:05:56.787
c4947aeec22a1ce074e26d660	org_eis_01	cffefed26910ff0e12c7dd6f7	Custom	\N	Repair — HP Pavilion Pavilion 15	1.000	337500.00	0.00	0.00	337500.00	\N	\N	2026-08-25 00:05:58.666
cb27f508a5586fa2f1db53a94	org_eis_01	c6dcafa8cb4c307af1aa4a3fa	Custom	\N	Mini PC i5 8/512	1.000	255000.00	0.00	0.00	255000.00	\N	\N	2026-08-25 00:06:00.536
c4bc1cd323b7f3cf240b60265	org_eis_01	c708c02b3ec9c9872efb201cd	Custom	\N	Phone cable USB-C 1m	1.000	132000.00	0.00	0.00	132000.00	\N	\N	2026-08-25 00:06:03.029
cf8b6a15847209dd0ea028b2c	org_eis_01	ccdfc7bdd9bb1047a42051d50	Custom	\N	Repair — lenovo Unknown	1.000	255000.00	0.00	0.00	255000.00	\N	\N	2026-08-25 00:06:04.957
c02691ee4766a80da0f334c2e	org_eis_01	c42000fefc2ccb69bd92a1661	Custom	\N	Repair — Asus Asus	1.000	35000.00	0.00	0.00	35000.00	\N	\N	2026-08-25 00:06:06.83
c5edc8b18b90bce98644d40cf	org_eis_01	c4f6d9f4e0a1b3e5913c945ae	Custom	\N	Repair — HP Pavilion Pavilion 15	1.000	209000.00	0.00	0.00	209000.00	\N	\N	2026-08-25 00:06:09.674
c2589a92535b0e9e626493131	org_eis_01	cf84a8fc15b1fdbc995537078	Custom	\N	Repair — HP ProBook 450 G8	1.000	139500.00	0.00	0.00	139500.00	\N	\N	2026-08-25 00:06:11.546
c142d0e2ce44a2787f57ac599	org_eis_01	cc3f66c60ffc3fbae7fdf7437	Custom	\N	Repair — HP ProBook 450 G8	1.000	507500.00	0.00	0.00	507500.00	\N	\N	2026-08-25 00:06:16.265
c1c31c6529f84505f5d555144	org_eis_01	c3038273f42cf8a728864ed6a	Custom	\N	Repair — HP ProBook 450 G8	1.000	297000.00	0.00	0.00	297000.00	\N	\N	2026-08-25 00:06:20.879
c76c94d4e6578f78f243b1d74	org_eis_01	c7d6a4c529472c00cab449320	Custom	\N	Repair — DELL INC DELL	1.000	192000.00	0.00	0.00	192000.00	\N	\N	2026-08-25 00:06:22.776
c17815097f96ad12d3c7c12db	org_eis_01	c9c0a8f976df11d7e4df0ea4e	Custom	\N	Repair — Lenovo ThinkPad T14	1.000	624000.00	0.00	0.00	624000.00	\N	\N	2026-08-25 00:06:24.656
c519beeb8e680593d829fdc52	org_eis_01	c46a350155ad5638f2f3f92ef	Custom	\N	Repair — Lenovo ThinkPad T14	1.000	279000.00	0.00	0.00	279000.00	\N	\N	2026-08-25 00:06:27.501
ca3bdbcfd662b41e8ce145a40	org_eis_01	cb25f5b6d2772962ea1e6a9c7	Custom	\N	Repair — DELL INC DELL	1.000	620000.00	0.00	0.00	620000.00	\N	\N	2026-08-25 00:06:29.371
c448821c8d2d63cc8ee9b2687	org_eis_01	c75ac0b792fa65368c7503b25	Custom	\N	Repair — Dell Latitude 5420	1.000	511500.00	0.00	0.00	511500.00	\N	\N	2026-08-25 00:06:31.247
c29bfc6173068cb374a82a73b	org_eis_01	cf9a8167bf4c41257d209b384	Custom	\N	Repair — Acer Aspire 5	1.000	816000.00	0.00	0.00	816000.00	\N	\N	2026-08-25 00:06:34.097
c0ce924e9d3c3be331b670a73	org_eis_01	cc6be95e285d4fd66f77d4126	Custom	\N	Hard drive 1TB	1.000	97500.00	0.00	0.00	97500.00	\N	\N	2026-08-25 00:06:35.963
c92f8cfa7e01223ea68443313	org_eis_01	c692bca00772de10da28b4408	Custom	\N	Repair — Acer Aspire 5	1.000	812500.00	0.00	0.00	812500.00	\N	\N	2026-08-25 00:06:38.812
cdcee2e93bc0c5d4481e17325	org_eis_01	c97c739b4e7cf6303f7ce119b	Custom	\N	Repair — Acer Aspire 5	1.000	240000.00	0.00	0.00	240000.00	\N	\N	2026-08-25 00:06:40.684
ca533fff70ed59464c889100c	org_eis_01	c813aba65595ab72f09c3adf8	Custom	\N	Repair — HP Pavilion Pavilion 15	1.000	1204000.00	0.00	0.00	1204000.00	\N	\N	2026-08-25 00:06:42.552
c19576d0bfc6c9ec3992f87a7	org_eis_01	c991452b139cda18072b2e163	Custom	\N	Repair — HP Pavilion Pavilion 15	1.000	306000.00	0.00	0.00	306000.00	\N	\N	2026-08-25 00:06:45.43
c24fb426f1ffa1393c25a0c71	org_eis_01	c9a168caa69b513c6977b34ff	Custom	\N	Repair — Asus Asus	1.000	480000.00	0.00	0.00	480000.00	\N	\N	2026-08-25 00:06:47.285
c3ab21bd339c58aa74cb7d015	org_eis_01	cfca949c8dde5ead741ec6060	Custom	\N	Repair — Dell Latitude 5420	1.000	35000.00	0.00	0.00	35000.00	\N	\N	2026-08-25 00:06:49.179
ca41da4916c50de06a68d795f	org_eis_01	ca36089c2683223ded7455d66	Custom	\N	Repair — lenovo Unknown	1.000	286000.00	0.00	0.00	286000.00	\N	\N	2026-08-25 00:06:51.916
c115cef923d2da238515ddb52	org_eis_01	c809573d5768506d3a6a4ccaf	Custom	\N	Repair — Asus Asus	1.000	344000.00	0.00	0.00	344000.00	\N	\N	2026-08-25 00:06:53.79
c8c3979fe69ebb4bf6d738df6	org_eis_01	cf78e0676b839c0cec0ca3666	Custom	\N	Repair — Lenovo ThinkPad T14	1.000	742500.00	0.00	0.00	742500.00	\N	\N	2026-08-25 00:06:56.634
c7ab2e792ba9c072b29dd296b	org_eis_01	c137d0864be5f94eeca247014	Custom	\N	Repair — Dell Latitude 5420	1.000	652500.00	0.00	0.00	652500.00	\N	\N	2026-08-25 00:06:58.514
c1aa0b8a1f88f0ffb06c98583	org_eis_01	c062d7878b33bb10995cfb951	Custom	\N	Repair — Acer Aspire 5	1.000	232500.00	0.00	0.00	232500.00	\N	\N	2026-08-25 00:07:00.379
cef58593e8ddc06dbf8ea0945	org_eis_01	c9efd1952804c3dcdc84651ca	Custom	\N	Repair — DELL INC DELL	1.000	1140000.00	0.00	0.00	1140000.00	\N	\N	2026-08-25 00:07:03.231
ca551acd9abd2c7ad093815be	org_eis_01	c06735e230875284ac833b58b	Custom	\N	Repair — DELL INC DELL	1.000	90000.00	0.00	0.00	90000.00	\N	\N	2026-08-25 00:07:05.098
c9e6fa233484ca8d2810fed13	org_eis_01	cd87bc06415e10049fbdcba3d	Custom	\N	Repair — Dell Latitude 5420	1.000	412500.00	0.00	0.00	412500.00	\N	\N	2026-08-25 00:07:07.006
ce73831cef024235c233e3c68	org_eis_01	c9325ebf7726f78b3eec01fa9	Custom	\N	Repair — lenovo Unknown	1.000	208000.00	0.00	0.00	208000.00	\N	\N	2026-08-25 00:07:09.746
c44478c438f8a7a6131052dab	org_eis_01	c3e070e11ebaf92cfb1d46f5e	Custom	\N	Repair — HP ProBook 450 G8	1.000	594000.00	0.00	0.00	594000.00	\N	\N	2026-08-25 00:07:11.62
cfa38fd1c6597a167996ad982	org_eis_01	c46ae77a33fc41666fd974347	Custom	\N	Power cable	1.000	87500.00	0.00	0.00	87500.00	\N	\N	2026-08-25 00:07:14.459
c03b7e9535213660be01c1a81	org_eis_01	cb13d4b7891c2bdc63470ea06	Custom	\N	Wireless mouse	1.000	240000.00	0.00	0.00	240000.00	\N	\N	2026-08-25 00:07:16.334
c7df84652bbaa74dbcec3b444	org_eis_01	cd15144415ed69a961525a2a9	Custom	\N	Repair — Asus Asus	1.000	441000.00	0.00	0.00	441000.00	\N	\N	2026-08-25 00:07:18.203
c97e0ed9ef5cc5d48ca08b9ed	org_eis_01	c26808bbd6dc3850cc0ae0dc7	Custom	\N	Repair — Lenovo ThinkPad T14	1.000	632500.00	0.00	0.00	632500.00	\N	\N	2026-08-25 00:07:21.08
c541580a3448d1760cbbc206c	org_eis_01	cb9b9296d088557acfd6c5e3a	Custom	\N	Repair — Asus Asus	1.000	280000.00	0.00	0.00	280000.00	\N	\N	2026-08-25 00:07:22.93
cf3f0104729b398592a672f53	org_eis_01	c8488c8b2365c017db7a53eb2	Custom	\N	Repair — HP Pavilion Pavilion 15	1.000	306000.00	0.00	0.00	306000.00	\N	\N	2026-08-25 00:07:24.811
cc32aca90a5cdb7b305968bc0	org_eis_01	c6bda028689ff996e7b6b13e0	Custom	\N	Repair — HP ProBook 450 G8	1.000	810000.00	0.00	0.00	810000.00	\N	\N	2026-08-25 00:07:27.654
cef725d64fc56d9940817e533	org_eis_01	c797f53feafbd79101fdd63c5	Custom	\N	Screen protector	1.000	42500.00	0.00	0.00	42500.00	\N	\N	2026-08-25 00:07:29.539
c8edd69c5f4b538e6653c7ee6	org_eis_01	c1e9578f6d48a342683ef537b	Custom	\N	Repair — Lenovo ThinkPad T14	1.000	318600.00	0.00	0.00	318600.00	\N	\N	2026-08-25 00:07:32.299
c1b3eb13a208f616096cb3923	org_eis_01	c2bfaa8712492f502d5cf0065	Custom	\N	Repair — lenovo Unknown	1.000	126000.00	0.00	0.00	126000.00	\N	\N	2026-08-25 00:07:34.168
c9ea6589802080b2dd766efde	org_eis_01	c69e3edff18f2a09f6448e029	Custom	\N	Repair — Lenovo ThinkPad T14	1.000	582000.00	0.00	0.00	582000.00	\N	\N	2026-08-25 00:07:36.032
c5a1d41c3034becd74ceb03ee	org_eis_01	cc00896574800e9cdaad5e233	Custom	\N	Repair — Lenovo ThinkPad T14	1.000	145000.00	0.00	0.00	145000.00	\N	\N	2026-08-25 00:07:38.911
cf9d9ceb039958f97547e66b3	org_eis_01	cb01f49fdd70f30ccf4d7f672	Custom	\N	Repair — Dell Latitude 5420	1.000	212500.00	0.00	0.00	212500.00	\N	\N	2026-08-25 00:07:42.654
c15f5fddf7090c1ebf80e1740	org_eis_01	cc9278f5f0ff46a1485d5b801	Custom	\N	Repair — Asus Asus	1.000	306000.00	0.00	0.00	306000.00	\N	\N	2026-08-25 00:07:45.471
cf8cc84ea145b1538b93d408e	org_eis_01	cc9b843b04fe021d1f5f24420	Custom	\N	Repair — Acer Aspire 5	1.000	180000.00	0.00	0.00	180000.00	\N	\N	2026-08-25 00:07:47.363
c36bc90ab3c71bf8462854683	org_eis_01	c9c1d36932c04e15996bfc030	Custom	\N	Repair — HP ProBook 450 G8	1.000	297000.00	0.00	0.00	297000.00	\N	\N	2026-08-25 00:07:50.207
c14f91108b226f2021a58e73f	org_eis_01	cfd8fd7b906bd66b6f49d30d6	Custom	\N	Repair — Acer Aspire 5	1.000	153000.00	0.00	0.00	153000.00	\N	\N	2026-08-25 00:07:52.213
c941188b7b09bfc1ebe4bcdcd	org_eis_01	cbc4033ce46125752ac1b9a1f	Custom	\N	Repair — Lenovo ThinkPad T14	1.000	899750.00	0.00	0.00	899750.00	\N	\N	2026-08-25 00:07:54.081
c7bbcfea9d7ea0ca2153c35fc	org_eis_01	c086bd648e6183ee6dd62c87a	Custom	\N	Repair — Acer Aspire 5	1.000	638000.00	0.00	0.00	638000.00	\N	\N	2026-08-25 00:07:56.798
ce2c7ff8723d6599c7bfa1b25	org_eis_01	c3a28661950d06d41a97c3fb9	Custom	\N	Repair — DELL INC DELL	1.000	270000.00	0.00	0.00	270000.00	\N	\N	2026-08-25 00:07:58.732
cb6cc3cbbe7b703a18cb99662	org_eis_01	cd6864db7bfafbc28e3bb2fc7	Custom	\N	Repair — Acer Aspire 5	1.000	1296000.00	0.00	0.00	1296000.00	\N	\N	2026-08-25 00:08:00.6
c2a0631e35cef6d8f44737cd8	org_eis_01	c401451063561ada960a02a30	Custom	\N	Repair — Acer Aspire 5	1.000	671500.00	0.00	0.00	671500.00	\N	\N	2026-08-25 00:19:02.342
c9cf3fb5943cea400f5df8f0b	org_eis_01	c413cd9c70763802462c042b6	Custom	\N	Repair — lenovo Unknown	1.000	62000.00	0.00	0.00	62000.00	\N	\N	2026-08-25 15:43:39.808
cb64dc4c7b457dc20aa9eb1f0	org_eis_01	cb7be7894cdbcf28cdebfb472	Custom	\N	Repair — Acer Aspire 5	1.000	232500.00	0.00	0.00	232500.00	\N	\N	2026-08-25 15:47:39.06
ccd9082aa36b8ab96c5d7449c	org_eis_01	c49592c31f32c812663492f84	Custom	\N	Repair — Acer Aspire 5	1.000	517500.00	0.00	0.00	517500.00	\N	\N	2026-08-25 15:55:19.897
c72da12da8d429b49e84644e2	org_eis_01	cd4b393f0e038422e49fe00ca	Custom	\N	Repair — Lenovo ThinkPad T14	1.000	165000.00	0.00	0.00	165000.00	\N	\N	2026-08-25 16:01:56.547
cea0adfb006585a2be5453b41	org_eis_01	ce4b749dbb466d000420110d4	Custom	\N	Repair — Asus Asus	1.000	216000.00	0.00	0.00	216000.00	\N	\N	2026-08-27 13:00:26.316
c93d21bc794315545708b23f2	org_eis_01	c806f7fa42dd608ecd270087c	Custom	\N	Repair — Acer Aspire 5	1.000	945500.00	0.00	0.00	945500.00	\N	\N	2026-08-27 13:10:27.66
c100adec9e4b3f130651f13d3	org_eis_01	c4c24741a32edc1f65a7a73cb	Custom	\N	Repair — Dell Latitude 5420	1.000	320000.00	0.00	0.00	320000.00	\N	\N	2026-08-28 12:09:36.996
c974875b0e4e2a88a39bae757	org_eis_01	c16b77395c7cec9eda64b1508	Custom	\N	Repair — DELL INC DELL	1.000	630000.00	0.00	0.00	630000.00	\N	\N	2026-08-28 15:27:18.162
cdd7828b12c040a83f4e37f1b	org_eis_01	cb5caee08b6a6c1988a7075ed	Custom	\N	Repair — HP Pavilion Pavilion 15	1.000	412500.00	0.00	0.00	412500.00	\N	\N	2026-08-28 15:36:30.486
ced3267f0590e43f823561ae3	org_eis_01	c18c53f830e8b74af9f93906d	Custom	\N	Phone cable USB-C 1m	2.000	1098000.00	0.00	0.00	2196000.00	\N	\N	2026-08-28 17:56:36.594
cc0faae726e4b287170cfc027	org_eis_01	c966d6e3f87353470c5dcd08c	Custom	\N	Router dual band	1.000	155000.00	0.00	0.00	155000.00	\N	\N	2026-08-30 08:02:06.925
c7a6dad9ae7c409fa5aca6ee5	org_eis_01	c905eda1e5829dfd99f7259ba	Part	c1a37fb9b8b77f52a72001623	Mini PC i5 8/512 (B)	2.000	30000.00	0.00	0.00	60000.00	1.000000	4500.00	2026-08-30 08:03:51.238
ca107c5827fab8774b91f582c	org_eis_01	c2f507f965c58dc356931a662	Custom	\N	Repair — HP ProBook 450 G8	1.000	225000.00	0.00	0.00	225000.00	\N	\N	2026-09-07 12:16:55.199
c2e405173bc1b6ad7e34f7f8d	org_eis_01	c0d912c86b560436a7507d69a	Custom	\N	Repair — HP Pavilion Pavilion 15	1.000	174000.00	0.00	0.00	174000.00	\N	\N	2026-09-07 12:21:35.775
c457718caa43f61062471b776	org_eis_01	c5875dc2ad33065f7f60683ac	Part	c7553d6170420f5eb3103c3ee	Monitor 24 inch	1.000	3040000.00	0.00	0.00	3040000.00	1.000000	2240000.00	2026-09-08 10:17:30.244
cf70b10eba84347c6287d8675	org_eis_01	c2b0d58ecd2ab20138f15f359	Custom	\N	Memory 16GB DDR4	1.000	138000.00	0.00	0.00	138000.00	\N	\N	2026-08-25 00:05:45.941
cf2e475b8a7ec473789a5df4e	org_eis_01	cc9d2c589a854b699741e6978	Custom	\N	Monitor 24 inch	1.000	82500.00	0.00	0.00	82500.00	\N	\N	2026-08-25 00:06:13.417
c900b220b613faa6826489f92	org_eis_01	c043110498382325a507be4c9	Custom	\N	Repair — DELL INC DELL	1.000	97500.00	0.00	0.00	97500.00	\N	\N	2026-08-25 00:06:18.145
\.


--
-- Data for Name: Job; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Job" (id, "jobNumber", status, "repairPath", "orgId", "branchId", "clientId", "deviceId", "createdById", "assignedToId", "deviceType", brand, model, "serialOrImei", accessories, "physicalNotes", "serviceType", "softwareOsInstall", "softwareDriversUpdates", "softwareDataBackupRestore", "softwareAccountSetup", "softwarePerformanceTune", "softwareThirdPartyApps", "softwareRequestedNotes", "softwareLicenseAttested", "softwareInstallerSource", "softwareInstallerSourceNote", "issueDescription", "workflowReason", "statusNote", "diagnosisNotes", "externalDiagnosis", "recommendedRepair", "recommendationOption", "communicationStatus", "clientConversationNote", "lastClientContactAt", "partsNeeded", "costEstimate", "finalCost", "vatApplicable", "externalTechFee", "externalPaid", "externalPaidAt", "externalPaidById", "externalPaymentRef", "clientPaid", "clientPaidAt", "clientPaidById", "clientPaymentRef", "invoiceNumber", "invoiceIssuedAt", "clientApproved", "approvalDate", "quotedAt", "quotationNumber", "repairTimeline", "timelineMinMinutes", "timelineMaxMinutes", "timelineConfidence", "timelineNote", "technicianNotes", "workDone", "partsReplaced", "receivedAt", "completedAt", "warrantyMonths", "warrantyExpiresAt", "deliveredAt", "deliveryMethod", "deliveredTo", "closedAt", "updatedAt") FROM stdin;
c49b862281979cf17b5c17532	EIS-4/2026/0004	COMPLETED	IN_HOUSE	org_eis_01	\N	ce241b88b6f2412c386929b4c	\N	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Mac mini	M2	\N	Charger	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Water spill on the keyboard	NONE	\N	Keyboard membrane damaged	\N	\N	PROCEED_REPAIR	NONE	Client OK with the price	2026-04-10 15:41:52.31	Hinge set	207000.00	297000.00	f	\N	f	\N	\N	\N	t	2026-06-03 05:51:13.554	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0004	2026-06-03 05:51:13.148	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Battery replacement	Hinge set	2026-04-10 15:00:00	2026-04-10 15:43:17.975	\N	\N	\N	\N	\N	\N	2026-08-06 07:32:38.531
c68c75093be6f3a8f5af89839	EIS-4/2026/0006	COMPLETED	EXTERNAL	org_eis_01	\N	c76ce8e9d6fd58f1993eeabf8	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Asus	Asus	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Overheats and switches off	PARTS_PENDING	Waiting for the client to approve the price	\N	Battery worn out	\N	PROCEED_REPAIR	NONE	Client asked for a day to decide	2026-04-10 16:04:09.475	SSD 256GB	520000.00	624000.00	f	0.00	t	2026-06-05 15:12:45.435	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-05 15:12:29.66	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-05 15:12:28.859	t	2026-04-10 16:05:55.112	\N	\N	\N	\N	\N	\N	\N	\N	System software installed again	SSD 256GB	2026-04-10 18:16:00	2026-05-21 06:53:31.759	\N	\N	\N	DELIVERY	Client's driver	\N	2026-06-05 15:12:45.436
cbd8ec1d246674149b4bebf8d	EIS-4/2026/0007	COMPLETED	EXTERNAL	org_eis_01	\N	c2530da55633b84c7b190d65c	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	HP Pavilion	Pavilion 15	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Wi-Fi keeps dropping	PARTS_PENDING	Client will collect tomorrow	\N	Short circuit near the charging port	\N	PROCEED_REPAIR	NONE	\N	2026-04-11 05:14:27.045	Hinge set	130000.00	286000.00	f	130000.00	t	2026-05-24 11:30:49.333	c2fc583a2caf72b9c98439bf1	\N	t	2026-07-08 08:25:15.094	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-5/2026/0007	2026-05-05 14:45:37.356	\N	\N	2026-06-10 12:55:33.676	EIS-4/QT/2026/0007	\N	\N	\N	\N	\N	\N	Screen replaced and tested	Hinge set	2026-04-11 05:14:06.208	2026-05-06 15:08:15.642	\N	\N	\N	DELIVERY	Client sent a rider	\N	2026-07-08 08:25:15.095
c6a82093dd313b2cc735faa76	EIS-4/2026/0008	COMPLETED	EXTERNAL	org_eis_01	\N	c069990a8b2064dc890482c14	cb22f2b3edbb7c621a06a52b8	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	DELL INC	DELL	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Water spill on the keyboard	NONE	\N	\N	\N	\N	PROCEED_REPAIR	NONE	Client asked for a day to decide	2026-04-12 05:54:25.085	\N	130000.00	208000.00	f	0.00	f	\N	\N	\N	t	2026-06-25 14:53:51.694	c5204bfc916eb95e5896b0501	\N	INV-2026-0017	2026-06-25 14:08:40.318	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-04-12 08:51:00	2026-06-25 14:54:31.242	\N	\N	\N	\N	\N	\N	2026-06-25 14:54:31.243
cfd2060f5022a63f90d7a85d7	EIS-4/2026/0009	COMPLETED	EXTERNAL	org_eis_01	\N	c069990a8b2064dc890482c14	c62b26822e6761b259a16d82f	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Acer	Aspire 5	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Screen flickers	NONE	\N	\N	\N	\N	PROCEED_REPAIR	NONE	Client approved by phone	2026-04-12 05:54:48.114	\N	0.00	594000.00	f	0.00	f	\N	\N	\N	t	2026-06-25 14:55:33.353	c5204bfc916eb95e5896b0501	\N	\N	2026-06-25 14:55:32.448	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-04-12 08:51:00	2026-06-25 14:55:48.131	\N	\N	\N	\N	\N	\N	2026-06-25 14:55:48.133
cc14c4cb81533bb8462388bf3	EIS-4/2026/0010	COMPLETED	IN_HOUSE	org_eis_01	\N	cfd4af66199684af8c2c17aa8	\N	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	WINDOWS_PC	DELL INC	DELL	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Camera not focusing	NONE	\N	Liquid marks on the board	\N	\N	PROCEED_REPAIR	NONE	\N	2026-04-14 12:10:11.296	Battery	0.00	35000.00	f	\N	f	\N	\N	\N	t	2026-06-05 16:10:00.662	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-05 16:09:58.83	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Screen replaced and tested	Battery	2026-04-12 09:29:31.659	2026-04-18 22:08:11.281	\N	\N	\N	DELIVERY	Client's driver	\N	2026-06-05 16:10:00.663
c0076e57fce1c1491a94497a1	EIS-4/2026/0011	IN_REPAIR	IN_HOUSE	org_eis_01	\N	ccd76a4160c2ba0ff689af640	\N	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Apple	iMac 24	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Wi-Fi keeps dropping	PARTS_PENDING	Client will collect tomorrow	Short circuit near the charging port	\N	\N	PROCEED_REPAIR	NONE	Client asked for a day to decide	2026-04-15 17:37:42.163	Battery	\N	\N	t	\N	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-04-13 05:03:03.95	\N	\N	\N	\N	\N	\N	\N	2026-04-25 18:36:43.21
c82f6beca3b906d567f51e679	EIS-4/2026/0013	READY_FOR_PICKUP	EXTERNAL	org_eis_01	\N	cb39af01c9a8134761d786599	\N	c2fc583a2caf72b9c98439bf1	c13e3c478ba3b2e65b32c4b63	MAC	Apple	MacBook Air 13 2019	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Does not power on	NONE	\N	Battery worn out	\N	\N	\N	NONE	\N	\N	\N	112500.00	247500.00	f	0.00	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	BIOS flashed	Hinge set	2026-04-13 12:18:18.652	\N	\N	\N	\N	\N	\N	\N	2026-05-06 10:40:13.456
cdeed7b918e74a7de68f7e140	EIS-4/2026/0015	COMPLETED	EXTERNAL	org_eis_01	\N	c341a4a900a2748b5b704c0da	c22eebe74d330813b1f352281	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_IPHONE	iphone	12	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	No sound from the speakers	PARTS_PENDING	Part ordered	\N	Liquid marks on the board	\N	PROCEED_REPAIR	NONE	Client approved by phone	2026-04-15 17:29:22.68	\N	362500.00	507500.00	f	0.00	t	2026-04-24 16:18:07.183	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-03 05:39:40.353	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0015	2026-06-03 05:39:39.894	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Battery replacement	none	2026-04-13 16:23:00	2026-04-24 16:18:29.141	\N	\N	\N	COURIER	Client sent a rider	\N	2026-06-03 05:39:40.354
c404fe27755b9eeb133b5c350	EIS-4/2026/0016	COMPLETED	EXTERNAL	org_eis_01	\N	c492d2d318f956d631602f33c	\N	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_IPHONE	Apple	iPhone 13	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Water spill on the keyboard	NONE	\N	\N	Liquid marks on the board	\N	PROCEED_REPAIR	NONE	\N	2026-04-16 17:38:56.044	Battery	0.00	0.00	f	0.00	t	2026-05-01 08:16:58.617	c2fc583a2caf72b9c98439bf1	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-04-16 17:38:26.9	2026-04-30 16:35:56.702	\N	\N	\N	\N	\N	\N	2026-05-01 08:16:58.619
c326e2ef35621e4abf16c9ef0	EIS-4/2026/0017	COMPLETED	IN_HOUSE	org_eis_01	\N	c59022521c86e7a678368848c	c4c178bad22199147ffec787b	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	macbook pro	13inch	TEST-SERIAL-11	None	Scratches on the lid	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Wi-Fi keeps dropping	NONE	\N	No fault found on the board	\N	\N	PROCEED_REPAIR	NONE	\N	2026-04-18 22:21:12.199	Charging port	0.00	480000.00	f	\N	f	\N	\N	\N	t	2026-06-05 16:09:31.313	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0017	2026-06-05 16:09:30.643	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	keyboard replacement	Charging port	2026-04-17 18:20:00	2026-04-18 22:23:19.943	\N	\N	\N	PICKUP	Client	\N	2026-06-05 16:09:31.314
c0a9cadc710b7606607d7d560	EIS-4/2026/0018	COMPLETED	IN_HOUSE	org_eis_01	\N	ceff9a55f2192a3e2e1955d15	c25848f30d117ce3230db1d08	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Apple	**	TEST-SERIAL-12	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Camera not focusing	NONE	\N	Display connector loose	\N	\N	PROCEED_REPAIR	NONE	Client OK with the price	2026-04-18 22:30:38.287	none	192000.00	320000.00	f	\N	f	\N	\N	\N	t	2026-08-28 12:09:38.539	c2fc583a2caf72b9c98439bf1	\N	EIS/INV/2026/0050	2026-08-28 12:09:20.935	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-04-16 16:29:00	2026-08-28 12:09:05.523	\N	\N	\N	\N	\N	\N	2026-08-28 12:09:38.674
cef1696c7751657f05893f245	EIS-4/2026/0020	COMPLETED	EXTERNAL	org_eis_01	\N	c230c2eac444a57fb131025ac	c66546d1af0e5fadd5e87d13e	c5204bfc916eb95e5896b0501	c13e3c478ba3b2e65b32c4b63	MAC	Apple	iMac 24	TEST-SERIAL-13	Case	not powering	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Does not power on	NONE	\N	\N	\N	\N	PROCEED_REPAIR	NONE	\N	2026-04-27 11:09:01.722	\N	120000.00	240000.00	f	0.00	t	2026-06-05 16:07:56.222	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-05 16:07:43.681	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-05 16:07:42.837	\N	\N	2026-04-27 11:09:02.122	EIS-4/QT/2026/0020	\N	\N	\N	\N	\N	\N	\N	\N	2026-04-27 12:49:00	2026-04-27 15:05:05.722	\N	\N	\N	\N	\N	\N	2026-06-05 16:07:56.223
ccfabe2dd8978f847e8862b30	EIS-4/2026/0023	READY_FOR_PICKUP	EXTERNAL	org_eis_01	\N	c1c06dd1711fd9c7899cbd917	c3a8cac8fb2a2a59c142b24cb	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	TABLET	Canon	Pixma	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Keyboard keys not responding	NONE	\N	No fault found on the board	\N	\N	\N	NONE	\N	\N	Charging port	345000.00	483000.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	\N	2026-07-30 13:04:24.839	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	keyboard replacement	Charging port	2026-04-28 15:43:00	\N	\N	\N	\N	\N	\N	\N	2026-07-30 13:04:24.843
cbba33ef1d8bf1202cda7284f	EIS-4/2026/0024	COMPLETED	IN_HOUSE	org_eis_01	\N	ca4ec69aa8db1264abf655897	cd2f2feee27cc63b59f5e7369	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Mac mini	M2	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Does not power on	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	0.00	816000.00	f	\N	f	\N	\N	\N	t	2026-06-05 16:04:28.988	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0024	2026-06-05 16:04:28.154	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Battery replacement	Battery	2026-04-22 15:45:00	2026-04-28 12:56:42.917	\N	\N	\N	PICKUP	Client sent a rider	\N	2026-06-05 16:04:28.989
c73043612c4439b1080e380b7	EIS-4/2026/0025	COMPLETED	IN_HOUSE	org_eis_01	\N	ca4ec69aa8db1264abf655897	c18703d814cc39d8c110a8ba3	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	macbook pro	13inch	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Screen flickers	NONE	\N	Liquid marks on the board	\N	\N	\N	NONE	\N	\N	Charging port	403000.00	511500.00	f	\N	f	\N	\N	\N	t	2026-06-05 16:03:41.348	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0025	2026-06-05 16:03:40.485	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	keyboard replacement	Charging port	2026-04-22 15:45:00	2026-04-28 12:50:05.818	\N	\N	\N	PICKUP	Client sent a rider	\N	2026-06-05 16:03:41.349
ced0023743c20b9535370d4bb	EIS-4/2026/0027	COMPLETED	EXTERNAL	org_eis_01	\N	c341a4a900a2748b5b704c0da	c8813315414f057367963a4ca	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_IPHONE	iphone	12	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Water spill on the keyboard	NONE	\N	\N	Storage failing	\N	\N	NONE	\N	\N	Screen	0.00	0.00	f	0.00	t	2026-05-03 17:05:35.071	c2fc583a2caf72b9c98439bf1	\N	f	\N	\N	\N	INV-EIS-5/2026/0027	2026-05-04 12:03:46.05	\N	\N	2026-05-04 12:02:57.967	EIS-4/QT/2026/0027	\N	\N	\N	\N	\N	\N	Battery replacement	Screen	2026-04-28 11:15:00	2026-05-03 17:05:44.345	\N	\N	\N	DELIVERY	Client	\N	2026-05-04 12:03:46.053
cf90d8da425013c6b5c13b7a9	EIS-5/2026/0001	DELIVERED	EXTERNAL	org_eis_01	\N	c4df6b05d3faae064b08e0a15	ced147e20fb548932b8ac39ac	c5204bfc916eb95e5896b0501	c64ae20131c65b256052364d2	WINDOWS_PC	DELL INC	DELL	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Keyboard keys not responding	NONE	\N	Short circuit near the charging port	Short circuit near the charging port	\N	\N	NONE	\N	\N	Battery	320000.00	560000.00	f	0.00	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Battery replacement	\N	2026-05-01 13:43:00	\N	\N	\N	\N	\N	\N	\N	2026-06-25 14:49:12.423
ca038eae644bb02d2cf56c03a	EIS-5/2026/0002	COMPLETED	EXTERNAL	org_eis_01	\N	c34e67bcbb29ce3d1b96df183	ce6d80741d3578fcb918dcb0f	c5204bfc916eb95e5896b0501	c13e3c478ba3b2e65b32c4b63	MAC	Mac mini	M2	\N	\N	Two screws missing	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Screen flickers	NONE	\N	Short circuit near the charging port	\N	\N	\N	NONE	\N	\N	Battery	210000.00	315000.00	f	210000.00	t	2026-05-05 15:21:51.165	c2fc583a2caf72b9c98439bf1	\N	t	2026-05-06 15:34:34.598	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-5/2026/0002	2026-05-05 14:59:48.876	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-04-25 17:10:00	2026-05-05 15:01:11.243	\N	\N	\N	DELIVERY	Client sent a rider	\N	2026-05-06 15:34:34.599
c1c52410a59f81d8b9f465d31	EIS-5/2026/0004	IN_REPAIR	IN_HOUSE	org_eis_01	\N	c570aeafd4bfd51d245a55d96	\N	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Apple	MacBook Pro 14	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	No sound from the speakers	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	\N	\N	t	\N	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-05-04 10:32:28.012	\N	\N	\N	\N	\N	\N	\N	2026-08-28 12:10:37.953
cd6c8296fb1ed40aadf13e3a1	EIS-5/2026/0005	READY_FOR_PICKUP	IN_HOUSE	org_eis_01	\N	c570aeafd4bfd51d245a55d96	\N	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Mac mini	M2	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Slow, freezes after start up	NONE	\N	Display connector loose	\N	\N	PROCEED_REPAIR	NONE	Client OK with the price	2026-05-09 10:23:05.716	Screen	486000.00	630000.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	EIS/INV/2026/0051	2026-08-28 15:27:15.11	\N	\N	2026-05-09 10:09:02.363	EIS-5/QT/2026/0005	\N	\N	\N	\N	\N	\N	Screen replaced and tested	Screen	2026-05-04 10:32:32.481	\N	\N	\N	\N	\N	\N	\N	2026-08-28 15:29:29.364
ce598141e2d1775077ec1fac0	EIS-5/2026/0006	IN_REPAIR	IN_HOUSE	org_eis_01	\N	c570aeafd4bfd51d245a55d96	c874828b70c60166d09f610a3	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Apple		TEST-SERIAL-22	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Overheats and switches off	NONE	\N	Keyboard membrane damaged	\N	\N	\N	NONE	\N	\N	Hinge set	0.00	412500.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	EIS/INV/2026/0052	2026-08-28 15:36:27.508	\N	\N	2026-05-09 08:40:33.978	EIS-5/QT/2026/0006	\N	\N	\N	\N	\N	\N	\N	\N	2026-05-04 10:35:08.181	\N	\N	\N	\N	\N	\N	\N	2026-08-28 15:36:32.31
c06442ebe29aff221dfc1495f	EIS-5/2026/0012	CLOSED	EXTERNAL	org_eis_01	\N	ca332397556dfab99b2b1e120	c414d518448202762e814633b	c5204bfc916eb95e5896b0501	c64ae20131c65b256052364d2	WINDOWS_PC	Acer	Aspire 5	TEST-SERIAL-23	\N	Clean	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Not charging	UNREPAIRABLE	\N	Keyboard membrane damaged	\N	\N	RETURN_UNREPAIRED	NONE	\N	2026-08-02 09:49:41.283	\N	460000.00	0.00	f	0.00	f	\N	\N	\N	t	2026-08-02 09:51:03.499	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-5/2026/0012	2026-05-06 11:59:55.869	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Charging port replaced	Charging port	2026-04-04 13:46:00	\N	\N	\N	\N	\N	\N	2026-08-02 09:51:03.499	2026-08-02 09:51:03.5
ced7882e6e522b3da473a0163	EIS-5/2026/0013	CLOSED	EXTERNAL	org_eis_01	\N	c46d06e5c0850ac15b62702b4	c6f987471da5aec4f01e4c2bc	c2fc583a2caf72b9c98439bf1	c13e3c478ba3b2e65b32c4b63	MAC	Apple	iMac 24	\N	None	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Broken hinges	UNREPAIRABLE	\N	Battery worn out	\N	\N	RETURN_UNREPAIRED	NONE	\N	2026-07-08 08:22:11.818	Hinge set	\N	0.00	t	\N	f	\N	\N	\N	t	2026-07-08 08:23:33.479	c2fc583a2caf72b9c98439bf1	\N	\N	\N	\N	\N	2026-06-08 07:19:11.907	EIS-5/QT/2026/0013	\N	\N	\N	\N	\N	\N	BIOS flashed	Hinge set	2026-05-07 12:11:00	\N	\N	\N	\N	\N	\N	2026-07-08 08:23:33.479	2026-07-08 08:23:33.48
cbba3e85057f1e9fb140c624b	EIS-5/2026/0014	COMPLETED	IN_HOUSE	org_eis_01	\N	ce2dbdbe4a956233e5b56d41e	ca90a1c6fcbb89de5c109f3d7	c5204bfc916eb95e5896b0501	c5ca26dc2c7772a13faf75d2b	MAC	macbook pro	13inch	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Not charging	NONE	\N	Battery worn out	\N	\N	\N	NONE	\N	\N	Fan	0.00	35000.00	f	\N	f	\N	\N	\N	t	2026-06-03 05:36:22.439	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0014	2026-06-03 05:36:22.027	t	2026-05-07 14:13:34.884	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-05-07 17:06:00	2026-05-07 14:13:51.312	\N	\N	\N	\N	\N	\N	2026-06-03 05:36:22.44
c151a23a8aa98850ea7eac9e9	EIS-5/2026/0015	COMPLETED	IN_HOUSE	org_eis_01	\N	c2f12d47c958388e044123458	ca24c6935d2e75474887e1db5	c5204bfc916eb95e5896b0501	c5ca26dc2c7772a13faf75d2b	MAC	Apple	MacBook Pro 14	\N	\N	\N	SOFTWARE	t	f	f	f	f	f	\N	t	COMPANY_LICENSE	\N	Water spill on the keyboard	NONE	\N	Storage failing	\N	\N	\N	NONE	\N	\N	\N	0.00	138000.00	f	\N	f	\N	\N	\N	t	2026-06-03 09:41:16.705	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-5/2026/0015	2026-05-15 04:56:20.362	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	keyboard replacement	none	2026-05-05 13:17:00	2026-05-15 04:55:53.704	\N	\N	\N	\N	\N	\N	2026-06-03 09:41:16.706
cbe96860538298d0b6ad5b571	EIS-5/2026/0016	COMPLETED	\N	org_eis_01	\N	ce3fd2c8e53821a8b48f02508	c6669bc33138e912a1af678dc	c5204bfc916eb95e5896b0501	\N	MAC	MacBook	Air	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Keyboard keys not responding	NONE	\N	Battery worn out	\N	\N	\N	NONE	\N	\N	Keyboard	97500.00	247000.00	f	\N	f	\N	\N	\N	t	2026-06-01 13:15:15.25	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-5/2026/0016	2026-05-29 20:28:51.323	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Charging port replaced	Keyboard	2026-05-08 13:22:00	2026-05-14 13:12:42.83	\N	\N	\N	\N	\N	\N	2026-06-01 13:15:37.562
c4fdcee50cc0cf11d6975d857	EI-2026-0012	CLOSED	\N	org_eis_01	\N	c5baf16cebb2cda53d4863f4c	\N	c2fc583a2caf72b9c98439bf1	\N	WINDOWS_PC	lenovo	Unknown	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Does not power on	UNREPAIRABLE	\N	\N	\N	\N	RETURN_UNREPAIRED	NONE	\N	2026-07-04 09:22:16.187	\N	\N	0.00	t	\N	f	\N	\N	\N	t	2026-07-04 09:22:55.864	c5204bfc916eb95e5896b0501	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-06-06 13:13:32.695	\N	\N	\N	\N	\N	\N	2026-07-04 09:22:55.864	2026-07-04 09:22:55.865
c6d63a0e35ad41dcbf1fdb21d	EIS-5/2026/0018	COMPLETED	IN_HOUSE	org_eis_01	\N	cd7c5fa577dd14348ee474a6a	ce0b9feb3ad916aae96d1451f	c5204bfc916eb95e5896b0501	\N	MAC	Apple		\N	\N	\N	SOFTWARE	t	f	f	f	f	f	\N	t	COMPANY_LICENSE	\N	Not charging	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	0.00	255000.00	f	\N	f	\N	\N	\N	t	2026-06-03 05:30:43.864	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0018	2026-06-03 05:30:43.45	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-05-14 11:00:00	2026-05-15 08:04:21.56	\N	\N	\N	\N	\N	\N	2026-06-03 05:30:43.865
c2a6d8b48d681c931af8ace9a	EIS-5/2026/0019	COMPLETED	IN_HOUSE	org_eis_01	\N	cd9a749766011fa9512c3e83e	ca535cb5e74de06536b0e0198	c5204bfc916eb95e5896b0501	\N	MAC	MacBook	Air	\N	\N	\N	SOFTWARE	t	f	f	f	f	f	Office install	t	COMPANY_LICENSE	\N	Broken hinges	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	0.00	97500.00	f	\N	f	\N	\N	\N	t	2026-06-05 16:05:02.319	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-05 16:05:01.427	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-05-14 11:09:00	2026-05-15 08:11:32.985	\N	\N	\N	\N	\N	\N	2026-06-05 16:05:02.32
c1f4a4caf9b1a705388b44e81	EIS-5/2026/0020	COMPLETED	EXTERNAL	org_eis_01	\N	cfde142d7325237e8fe128785	c266c143944e1562f7f2f9743	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Dell	Latitude 5420	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Broken hinges	NONE	\N	Display connector loose	\N	\N	\N	NONE	\N	\N	Fan	172500.00	345000.00	f	0.00	t	2026-06-01 13:17:13.897	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-03 05:25:52.647	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0020	2026-06-03 05:25:52.172	\N	\N	2026-05-15 11:38:49.655	EIS-5/QT/2026/0020	\N	\N	\N	\N	\N	\N	\N	\N	2026-05-14 14:32:00	2026-05-29 05:34:46.602	\N	\N	\N	\N	\N	\N	2026-06-03 05:25:52.648
c3cb6c056afd1601eb8f8df76	EIS-5/2026/0021	COMPLETED	IN_HOUSE	org_eis_01	\N	c1a5923bc189deb4083a9d52e	cbd97d19e7448c28d3b98250c	c5204bfc916eb95e5896b0501	c49534bf360c86136c6c382b0	MAC	MacBook	Air	\N	Bag and charger	Clean	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Overheats and switches off	NONE	\N	Storage failing	\N	\N	\N	NONE	\N	\N	\N	1897500.00	1815000.00	f	\N	f	\N	\N	\N	t	2026-06-03 05:27:42.209	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0021	2026-06-03 05:27:41.727	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	keyboard replacement	Charging port	2026-05-16 17:29:00	2026-05-22 10:03:48.276	\N	\N	\N	DELIVERY	Client sent a rider	\N	2026-06-03 05:27:42.21
c84ee175779f0934d8430b7f4	EIS-5/2026/0022	COMPLETED	\N	org_eis_01	\N	c2f12d47c958388e044123458	cecf6793485d055d014e280d8	c5204bfc916eb95e5896b0501	\N	MAC	Apple		\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	No sound from the speakers	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	449500.00	620000.00	f	\N	f	\N	\N	\N	t	2026-06-05 16:02:30.866	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-05 16:02:30.038	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-05-20 09:51:00	2026-05-21 06:52:56.066	\N	\N	\N	\N	\N	\N	2026-06-05 16:02:30.867
ceba9351c657cb47261d8d3b1	EIS-5/2026/0023	COMPLETED	EXTERNAL	org_eis_01	\N	c3784725122ae941dfd869774	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Dell	Latitude 5420	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Screen flickers	NONE	\N	Display connector loose	\N	\N	\N	NONE	\N	\N	\N	37500.00	255000.00	f	0.00	t	2026-06-01 13:16:23.916	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-03 05:34:47.377	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0023	2026-06-03 05:34:46.939	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-05-24 11:27:27.734	2026-05-27 07:25:14.426	\N	\N	\N	PICKUP	Client	\N	2026-06-03 05:34:47.378
c1f16e6f55294435cb8da2654	EI-2026-0002	COMPLETED	EXTERNAL	org_eis_01	\N	c2966a57c6b5cddf6d5295afe	c363f6883b098caff9ea21c7f	c2fc583a2caf72b9c98439bf1	cd405b7459427b3d334b8b7f4	WINDOWS_PC	HP Pavilion	Pavilion 15	TEST-SERIAL-35	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Not charging	NONE	\N	Keyboard membrane damaged	\N	\N	\N	NONE	\N	\N	Charging port	250000.00	337500.00	f	250000.00	t	2026-06-03 10:31:14.565	c2fc583a2caf72b9c98439bf1	MM	t	2026-06-03 05:28:25.911	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0002	2026-06-03 05:28:25.526	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	System software installed again	Charging port	2026-05-25 11:00:00	2026-05-26 08:10:34.784	\N	\N	\N	\N	\N	\N	2026-06-03 10:31:14.566
ce36159f57f7f9d5696b55bdc	EI-2026-0004	IN_REPAIR	\N	org_eis_01	\N	ce5550e586d4bc709c2598ab0	c7189b6bbd05e66ccec50934a	c5204bfc916eb95e5896b0501	\N	MAC	macbook pro	13inch	\N	\N	Two screws missing	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Does not power on	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	\N	\N	t	\N	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-05-29 13:12:00	\N	\N	\N	\N	\N	\N	\N	2026-06-02 09:36:34.254
cf5eed4944d598f97e3f45564	EI-2026-0005	COMPLETED	EXTERNAL	org_eis_01	\N	c9f7fcb3a347632e0a9c38dbd	cf7bbe627b2db31f270fbd5ce	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_IPHONE	iPhone	XR Black	\N	Bag and charger	Scratches on the lid	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Camera not focusing	NONE	\N	No fault found on the board	\N	\N	\N	NONE	\N	\N	SSD 256GB	697500.00	1069500.00	f	\N	t	2026-06-01 13:16:34.868	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-01 13:17:46.565	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0005	2026-06-01 13:17:46.154	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	keyboard replacement	SSD 256GB	2026-05-29 12:47:00	2026-05-30 13:57:00.644	\N	\N	\N	\N	\N	\N	2026-06-01 13:17:46.566
c1ebbb294296aff6c690009ac	EI-2026-0006	COMPLETED	EXTERNAL	org_eis_01	\N	c5723f45fd87773bece643938	c94237f5500a3525c4be1c3da	c2fc583a2caf72b9c98439bf1	c13e3c478ba3b2e65b32c4b63	MAC	macbook pro	13inch	\N	Bag and charger	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Broken hinges	NONE	\N	Battery worn out	Battery worn out	\N	PROCEED_REPAIR	NONE	\N	2026-06-03 07:56:36.714	\N	165000.00	412500.00	f	\N	t	2026-06-03 10:30:22.684	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-03 05:34:01.235	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0006	2026-06-24 14:23:06.63	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-05-28 14:49:00	2026-06-03 07:54:21.452	\N	\N	\N	COURIER	Client's driver	\N	2026-06-24 14:23:06.882
c3bbc3eca79e29864b4a17530	EI-2026-0007	COMPLETED	EXTERNAL	org_eis_01	\N	c05ad596fc96557d831bec402	c30bcbc55407ffdee0374ee83	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	TABLET	JBL	Speaker	\N	Charger	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	No sound from the speakers	NONE	\N	\N	Battery worn out	\N	\N	NONE	\N	\N	Battery	169000.00	286000.00	f	\N	t	2026-06-06 13:30:35.029	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-06 13:27:05.746	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-06 13:27:04.904	\N	\N	2026-06-02 10:27:07.299	QT-EI-2026-0007	\N	\N	\N	\N	\N	\N	Fan cleaned, thermal paste renewed	Battery	2026-05-29 12:52:00	2026-06-06 13:30:17.06	\N	\N	\N	COURIER	Client	\N	2026-06-06 13:30:35.03
cd14084318015d37155e06348	EI-2026-0008	COMPLETED	\N	org_eis_01	\N	c0a21558ee577d62e64fb7ce7	c447ee74e3b3cec897ea1b277	c2fc583a2caf72b9c98439bf1	\N	MAC	Apple	iMac 24	\N	None	Two screws missing	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Does not power on	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	290000.00	652500.00	f	\N	f	\N	\N	\N	t	2026-06-12 15:03:11.27	c5204bfc916eb95e5896b0501	\N	\N	2026-06-12 15:03:09.511	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-06-02 13:05:55.526	2026-06-11 14:24:13.241	\N	\N	\N	\N	\N	\N	2026-06-12 15:03:11.272
c4e58c6495f923b5d43f9a987	EI-2026-0009	COMPLETED	IN_HOUSE	org_eis_01	\N	c2530da55633b84c7b190d65c	cede7191b9923745fd0424883	c5204bfc916eb95e5896b0501	c5ca26dc2c7772a13faf75d2b	MAC	Apple	MacBook Air 13 2019	TEST-SERIAL-41	\N	Two screws missing	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Stuck on the logo	NONE	\N	Liquid marks on the board	\N	\N	\N	NONE	\N	\N	Hinge set	0.00	90000.00	f	\N	f	\N	\N	\N	t	2026-07-08 08:20:10.868	c2fc583a2caf72b9c98439bf1	\N	INV-2026-0016	2026-06-24 10:55:35.73	\N	\N	2026-06-10 12:55:46.713	QT-EI-2026-0009	\N	\N	\N	\N	\N	\N	Screen replaced and tested	Hinge set	2026-06-06 12:11:00	2026-06-16 13:25:35.655	\N	\N	\N	\N	\N	\N	2026-07-08 08:20:10.869
cae092dc1ca1c2018e48af197	EI-2026-0010	COMPLETED	IN_HOUSE	org_eis_01	\N	c2530da55633b84c7b190d65c	c0f74e4a13ac591c35108aa20	c5204bfc916eb95e5896b0501	c5ca26dc2c7772a13faf75d2b	MAC	Apple	**	TEST-SERIAL-42	\N	Clean	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Does not power on	NONE	\N	Battery worn out	\N	\N	\N	NONE	\N	\N	Battery	0.00	306000.00	f	\N	f	\N	\N	\N	t	2026-07-08 08:19:43.116	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-7/2026/0010	2026-07-08 08:19:42.218	\N	\N	2026-06-10 12:55:41.722	QT-EI-2026-0010	\N	\N	\N	\N	\N	\N	Battery replacement	Battery	2026-06-06 12:11:00	2026-06-16 13:24:18.494	\N	\N	\N	\N	\N	\N	2026-07-08 08:19:43.117
cba7db9038d37dec45deb6c98	EI-2026-0011	IN_REPAIR	IN_HOUSE	org_eis_01	\N	c98737d44104a7239785e9a0d	cf95042f1d9542c7a948a6a81	c5204bfc916eb95e5896b0501	c5ca26dc2c7772a13faf75d2b	MAC	Apple	MacBook Pro 14	\N	\N	Clean	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Slow, freezes after start up	NONE	\N	No fault found on the board	\N	\N	\N	NONE	\N	\N	Battery	\N	\N	t	\N	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Screen replaced and tested	Battery	2026-06-04 12:43:00	\N	\N	\N	\N	\N	\N	\N	2026-08-01 20:30:24.009
c725285ca9e4b0cc390276d23	EI-2026-0014	COMPLETED	EXTERNAL	org_eis_01	\N	cd630c610dd7ae944d0a1dfb9	c9dfe76bb32be142ab3824b81	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	HP	ProBook 450 G8	\N	none	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Wi-Fi keeps dropping	NONE	\N	Short circuit near the charging port	\N	\N	\N	NONE	\N	\N	Fan	224000.00	344000.00	f	\N	t	2026-06-08 15:02:25.25	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-08 15:02:14.398	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-08 15:02:13.392	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	System software installed again	Fan	2026-05-19 17:58:00	2026-06-08 15:03:14.257	\N	\N	\N	\N	\N	\N	2026-06-08 15:03:14.259
c5f19eebf03039ca4ff2dfa72	EI-2026-0015	COMPLETED	EXTERNAL	org_eis_01	\N	c113cad1fda371b3afdd30713	cb764749dc487e05bf540a6e3	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_IPHONE	iphone	12	\N	Bag and charger	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	not powering	NONE	\N	Storage failing	\N	\N	\N	NONE	\N	\N	Fan	297000.00	742500.00	f	\N	t	2026-06-09 11:28:02.92	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-09 10:15:11.573	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-09 10:15:10.55	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Charging port replaced	Fan	2026-06-08 15:23:32.073	2026-06-08 15:31:57.357	\N	\N	\N	\N	\N	\N	2026-06-09 11:28:02.921
c1e798cac3e47a3a6afd2d4b9	EI-2026-0016	COMPLETED	\N	org_eis_01	\N	c62595690ea304ba2a1b3ecc0	ca2412905f45781eca563423f	c5204bfc916eb95e5896b0501	\N	PHONE_IPHONE	Apple	iPhone 14 Plus	TEST-SERIAL-46	none	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Water spill on the keyboard	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	124000.00	232500.00	f	\N	f	\N	\N	\N	t	2026-06-13 14:43:57.65	c5204bfc916eb95e5896b0501	\N	INV-EIS-6/2026/0016	2026-06-13 14:43:56.925	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Board cleaned and dried	Screen	2026-06-13 12:23:00	2026-06-13 14:44:07.115	\N	\N	\N	\N	\N	\N	2026-06-13 14:44:07.117
ccd1a7b179e2ca0a71014cc36	EI-2026-0017	COMPLETED	EXTERNAL	org_eis_01	\N	c22183e0edf6313ab8f35ed3c	c86f359f1082104b676dbf084	c5204bfc916eb95e5896b0501	c13e3c478ba3b2e65b32c4b63	MAC	Apple	MacBook Pro 14	TEST-SERIAL-47	Case	Two screws missing	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Cracked screen, touch still works	NONE	\N	Keyboard membrane damaged	\N	\N	\N	NONE	\N	\N	Charging port	160000.00	280000.00	f	\N	f	\N	\N	\N	t	2026-07-08 08:18:44.455	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-7/2026/0017	2026-07-08 08:18:43.412	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	keyboard replacement	Charging port	2026-06-13 14:52:00	2026-06-16 13:22:27.436	\N	\N	\N	\N	\N	\N	2026-07-08 08:18:44.456
ca3b838179bb88dc8cca1166e	EI-2026-0018	COMPLETED	EXTERNAL	org_eis_01	\N	ce1d00b8d9550ccdd07633df5	\N	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_IPHONE	Apple	iPhone 13	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Water spill on the keyboard	NONE	\N	Short circuit near the charging port	\N	\N	\N	NONE	\N	\N	Keyboard	517500.00	632500.00	f	\N	f	\N	\N	\N	t	2026-07-08 08:17:03.204	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-7/2026/0018	2026-07-08 08:17:02.075	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-06-15 14:27:28.254	2026-06-16 13:15:13.375	\N	\N	\N	\N	\N	\N	2026-07-08 08:17:03.205
c748356d2b181b36e01f00ddb	EI-2026-0019	COMPLETED	IN_HOUSE	org_eis_01	\N	c7bd5d3a57b68feca8c3b5c3e	c2e4b741f78961df53f305d3d	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	macbook pro	13inch	TEST-SERIAL-49	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Cracked screen, touch still works	NONE	\N	No fault found on the board	\N	\N	\N	NONE	\N	\N	Keyboard	902500.00	1140000.00	f	\N	f	\N	\N	\N	t	2026-06-17 10:23:25.147	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-17 10:23:24.032	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Screen replaced and tested	Keyboard	2026-06-16 13:57:01.978	2026-06-17 10:23:07.099	\N	\N	\N	\N	\N	\N	2026-06-17 10:23:25.148
ca8ee1cd59adb6e0d995f692a	EI-2026-0020	COMPLETED	IN_HOUSE	org_eis_01	\N	c2f6c0194da479d9e0520fa41	cc419f739d104acd3ed886a5f	c5204bfc916eb95e5896b0501	\N	MAC	Apple	iMac 24	\N	\N	\N	SOFTWARE	t	f	f	f	f	f	\N	t	\N	\N	Water spill on the keyboard	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	0.00	87500.00	f	\N	f	\N	\N	\N	t	2026-06-27 15:57:00.271	c5204bfc916eb95e5896b0501	\N	\N	2026-06-27 15:56:59.202	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-06-27 18:54:00	2026-06-27 15:59:12.266	\N	\N	\N	\N	\N	\N	2026-06-27 15:59:12.267
cb2b629403bb6536445a38e6b	EI-2026-0021	COMPLETED	IN_HOUSE	org_eis_01	\N	c3070145d083894b2a91968f1	ce2ba07af8ad1e4330cba27b6	c5204bfc916eb95e5896b0501	c5ca26dc2c7772a13faf75d2b	MAC	macbook pro	13inch	\N	\N	\N	SOFTWARE	t	f	f	f	f	f	\N	t	\N	\N	Overheats and switches off	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	0.00	240000.00	f	\N	f	\N	\N	\N	t	2026-07-03 15:06:40.651	c5204bfc916eb95e5896b0501	\N	INV-EIS-7/2026/0021	2026-07-03 15:06:39.725	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-07-03 18:03:00	2026-07-03 15:06:50.029	3	2026-10-03 15:06:50.029	\N	\N	\N	\N	2026-08-05 18:20:48.411
c8fd2f17bb0abc3e98c138a55	EI-2026-0022	COMPLETED	\N	org_eis_01	\N	c32bf6abd68e18bfa63633761	c5d9c09a9ddaf7a2329731219	c5204bfc916eb95e5896b0501	\N	PHONE_ANDROID	Tecno	Spark 20	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Slow, freezes after start up	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	315000.00	441000.00	f	\N	f	\N	\N	\N	t	2026-07-03 15:26:06.574	c5204bfc916eb95e5896b0501	\N	INV-EIS-7/2026/0022	2026-07-03 15:26:03.506	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-07-01 18:20:00	2026-07-03 15:26:31.046	\N	\N	\N	\N	\N	\N	2026-07-03 15:26:31.047
ce226af6e751f4136d4f9915e	EI-2026-0023	COMPLETED	IN_HOUSE	org_eis_01	\N	ca089d0f188e585adf4cfb6c7	cdd8d3c6828bd27307ba99778	c5204bfc916eb95e5896b0501	\N	MAC	Apple		\N	Charger	\N	SOFTWARE	f	f	f	f	f	t	\N	t	OPEN_SOURCE	\N	No sound from the speakers	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	0.00	42500.00	f	\N	f	\N	\N	\N	t	2026-07-08 11:04:37.16	c5204bfc916eb95e5896b0501	\N	INV-EIS-7/2026/0023	2026-07-08 11:04:35.95	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-07-07 12:36:00	2026-07-08 11:00:51.567	\N	\N	\N	\N	\N	\N	2026-07-08 11:04:37.161
cdc7a5f11c8a58709d76a65cf	EI-2026-0024	COMPLETED	\N	org_eis_01	\N	c35ff2999e0eaa9b64feae13b	c3447fa7dd0110235351dd09f	c5204bfc916eb95e5896b0501	\N	MAC	Apple		\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Wi-Fi keeps dropping	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	324000.00	810000.00	f	\N	f	\N	\N	\N	t	2026-07-08 10:56:48.016	c5204bfc916eb95e5896b0501	\N	INV-EIS-7/2026/0024	2026-07-08 10:56:47.004	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-07-04 18:38:00	2026-07-08 10:57:03.163	\N	\N	\N	\N	\N	\N	2026-07-08 10:57:03.164
c964ce74e694790bdf8e17ddc	EI-2026-0025	COMPLETED	EXTERNAL	org_eis_01	\N	c2530da55633b84c7b190d65c	c110a9d0948625cea4956b2e1	c5204bfc916eb95e5896b0501	c64ae20131c65b256052364d2	WINDOWS_PC	Dell	Latitude 5420	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Cracked screen, touch still works	PARTS_PENDING	\N	Keyboard membrane damaged	\N	\N	PROCEED_REPAIR	APPROVED	\N	2026-09-07 12:18:26.744	Keyboard	125000.00	225000.00	f	\N	t	2026-09-07 12:17:41.175	c2fc583a2caf72b9c98439bf1	\N	t	2026-09-07 12:16:57.79	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-8/2026/0025	2026-08-02 09:59:29.603	\N	\N	2026-08-02 09:58:00.615	QT-EI-2026-0025	30	\N	\N	\N	\N	\N	Fan cleaned, thermal paste renewed	Keyboard	2026-06-18 18:39:00	2026-07-08 08:16:04.578	\N	\N	\N	\N	\N	\N	2026-09-07 12:18:26.746
c6398acda28752cc2b5510dd3	EI-2026-0026	COMPLETED	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c5204bfc916eb95e5896b0501	c64ae20131c65b256052364d2	WINDOWS_PC	Lenovo	ThinkPad T14	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	No sound from the speakers	NONE	\N	Short circuit near the charging port	Short circuit near the charging port	\N	\N	NONE	\N	\N	Battery	150000.00	318600.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	INV-EIS-7/2026/0026	2026-07-13 08:39:24.674	\N	\N	2026-07-13 08:35:07.189	QT-EI-2026-0026	\N	\N	\N	\N	\N	\N	System software installed again	Battery	2026-07-07 15:40:38.293	2026-07-13 08:30:08.612	\N	\N	\N	\N	\N	\N	2026-07-13 08:39:24.905
c119f198ea1cbc26ca2da7f46	EI-2026-0027	COMPLETED	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	HP Pavilion	Pavilion 15	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Wi-Fi keeps dropping	NONE	\N	Battery worn out	Battery worn out	\N	PROCEED_REPAIR	NONE	\N	2026-08-04 21:12:10.923	SSD 256GB	102000.00	212500.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	INV-EIS-8/2026/0027	2026-08-04 21:13:05.061	\N	\N	2026-07-13 17:03:54.214	QT-EI-2026-0027	\N	\N	\N	\N	\N	\N	BIOS flashed	\N	2026-07-13 08:24:15.197	2026-08-04 21:13:02.562	\N	\N	\N	\N	\N	\N	2026-08-04 21:13:05.432
cd5839fbe717e0809b04ea79d	EI-2026-0028	COMPLETED	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Lenovo	ThinkPad T14	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Water spill on the keyboard	NONE	\N	Display connector loose	Display connector loose	\N	\N	NONE	\N	\N	Fan	360000.00	582000.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	INV-EIS-7/2026/0028	2026-07-15 14:08:40.54	\N	\N	2026-07-13 17:03:31.176	QT-EI-2026-0028	\N	\N	\N	\N	\N	\N	BIOS flashed	\N	2026-07-13 08:24:23.152	2026-07-15 12:26:32.156	\N	\N	\N	\N	\N	\N	2026-08-03 11:35:57.18
c0061b1c8271158202f0a03b6	EI-2026-0029	COMPLETED	EXTERNAL	org_eis_01	\N	ce241b88b6f2412c386929b4c	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	lenovo	Unknown	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Slow, freezes after start up	NONE	\N	Battery worn out	Battery worn out	\N	PROCEED_REPAIR	NONE	Client OK with the price	2026-08-27 13:09:35.762	SSD 256GB	356500.00	945500.00	f	\N	t	2026-08-27 13:11:01.429	c2fc583a2caf72b9c98439bf1	\N	t	2026-08-27 13:10:30.207	c2fc583a2caf72b9c98439bf1	\N	EIS/INV/2026/0047	2026-08-27 13:10:25.552	\N	\N	\N	\N	6	\N	\N	\N	\N	\N	System software installed again	SSD 256GB	2026-07-14 11:20:32.539	2026-07-24 12:10:55.408	\N	\N	\N	\N	\N	\N	2026-08-27 13:11:01.43
c9c3706f32738cb05caa0e252	EI-2026-0030	COMPLETED	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	lenovo	Unknown	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	No sound from the speakers	NONE	\N	Keyboard membrane damaged	Keyboard membrane damaged	\N	REPLACE_DEVICE	NONE	\N	2026-08-05 16:07:21.802	SSD 256GB	720000.00	1296000.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	INV-EI-2026-0030	2026-08-12 20:31:52.454	\N	\N	2026-07-31 08:41:01.655	QT-EI-2026-0030	\N	\N	\N	\N	\N	\N	System software installed again	SSD 256GB	2026-07-15 08:19:02.737	2026-08-12 20:31:51.612	\N	\N	\N	PICKUP	\N	\N	2026-08-12 20:31:52.652
c36edeb8ee8d1354cccc34eb3	EI-2026-0031	COMPLETED	EXTERNAL	org_eis_01	\N	c28da01329ba212472103b99d	c581bf4213d3879e1f74051ea	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Dell	Latitude 5420	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Keyboard keys not responding	NONE	\N	Storage failing	\N	\N	\N	NONE	\N	\N	Screen	45000.00	126000.00	f	\N	f	\N	\N	\N	t	2026-07-15 12:24:40.297	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-7/2026/0031	2026-07-15 12:24:39.438	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-07-13 11:23:00	2026-07-15 12:25:20.537	3	2026-10-15 12:25:20.537	\N	\N	\N	\N	2026-08-05 16:31:40.051
c80a10da6cea843a237b6e844	EI-2026-0032	COMPLETED	IN_HOUSE	org_eis_01	\N	cc0ab3a212ce59b589a87e0a3	cf7b038aad44da6964a88d6ee	c5204bfc916eb95e5896b0501	c5ca26dc2c7772a13faf75d2b	MAC	macbook pro	13inch	\N	none	Cracked back	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Battery drains fast	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	94500.00	270000.00	f	\N	f	\N	\N	\N	t	2026-08-12 13:44:06.581	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-7/2026/0032	2026-08-12 13:44:52.679	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-07-23 09:29:00	2026-08-12 13:44:51.741	\N	\N	\N	PICKUP	\N	\N	2026-08-12 13:44:52.879
c617fd978aee760a98d0a35d5	EI-2026-0033	COMPLETED	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Lenovo	ThinkPad T14	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Battery drains fast	PARTS_PENDING	\N	Keyboard membrane damaged	Keyboard membrane damaged	\N	PROCEED_REPAIR	NONE	\N	2026-08-25 01:08:30.729	Hinge set	43500.00	174000.00	f	\N	t	2026-09-07 12:22:11.058	c2fc583a2caf72b9c98439bf1	\N	t	2026-09-07 12:21:37.315	c2fc583a2caf72b9c98439bf1	\N	EIS/INV/2026/0055	2026-09-07 12:21:35.124	\N	\N	\N	\N	5	\N	\N	\N	\N	\N	Screen replaced and tested	Hinge set	2026-07-24 10:27:27.085	2026-07-24 12:10:02.029	3	2026-10-24 12:10:02.029	\N	\N	\N	\N	2026-09-07 12:22:11.059
c3c30a3f03416d2e60fc382ee	EI-2026-0034	IN_REPAIR	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Asus	Asus	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Overheats and switches off	NONE	\N	Storage failing	Storage failing	\N	PROCEED_REPAIR	NONE	\N	2026-08-05 15:59:22.691	SSD 256GB	787500.00	1155000.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	14	\N	\N	\N	\N	\N	Fan cleaned, thermal paste renewed	SSD 256GB	2026-07-29 14:03:40.863	\N	3	2026-11-05 16:00:51.847	\N	\N	\N	\N	2026-08-26 03:19:31.427
c541dd6fc77965dc63d0fa9dd	EI-2026-0035	COMPLETED	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	DELL INC	DELL	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Stuck on the logo	NONE	\N	Keyboard membrane damaged	Keyboard membrane damaged	\N	PROCEED_REPAIR	NONE	\N	2026-08-05 15:38:54.053	Keyboard	59500.00	153000.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	INV-EIS-8/2026/0035	2026-08-05 15:41:25.358	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Fan cleaned, thermal paste renewed	Keyboard	2026-07-29 14:04:04.96	2026-08-05 15:41:23.932	3	2026-11-05 15:41:23.932	\N	\N	\N	\N	2026-08-05 15:43:02.525
cbdda512169510427740291f0	EI-2026-0036	COMPLETED	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Lenovo	ThinkPad T14	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Stuck on the logo	NONE	\N	Short circuit near the charging port	Short circuit near the charging port	\N	PROCEED_REPAIR	NONE	\N	2026-08-05 15:34:00.32	Fan	132000.00	297000.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	INV-EIS-8/2026/0036	2026-08-05 15:35:23.875	\N	\N	2026-07-31 08:27:19.24	QT-EI-2026-0036	\N	\N	\N	\N	\N	\N	Battery replacement	Fan	2026-07-29 14:04:39.533	2026-08-05 15:35:22.488	3	2026-11-05 15:35:22.488	\N	\N	\N	\N	2026-08-05 15:35:58.65
c4959fdd7db328005c4ffc3be	EI-2026-0039	COMPLETED	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Lenovo	ThinkPad T14	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Battery drains fast	NONE	\N	Keyboard membrane damaged	Keyboard membrane damaged	\N	PROCEED_REPAIR	NONE	\N	2026-08-05 15:20:23.903	Charging port	136000.00	306000.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	INV-EIS-8/2026/0039	2026-08-05 15:21:17.52	\N	\N	2026-07-31 08:26:54.981	QT-EI-2026-0039	\N	\N	\N	\N	\N	\N	Charging port replaced	Charging port	2026-07-30 11:55:36.418	2026-08-05 15:21:16.143	3	2026-11-05 15:21:16.143	\N	\N	\N	\N	2026-08-05 15:22:42.364
c9e2ca83eaec22aa64cd46ced	EAGLE-INFO-SOLUTIONS-EI-2026-0040	COMPLETED	EXTERNAL	org_eis_01	\N	ce241b88b6f2412c386929b4c	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Dell	Latitude 5420	TEST-SERIAL-68	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Water spill on the keyboard	NONE	\N	\N	No fault found on the board	\N	PROCEED_REPAIR	NONE	\N	2026-08-06 07:41:36.863	Fan	312500.00	899750.00	f	\N	f	\N	\N	\N	t	2026-08-21 07:22:19.863	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-8/2026/0040	2026-08-06 07:45:43.614	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Fan cleaned, thermal paste renewed	Fan	2026-08-06 07:36:17.421	2026-08-06 07:45:41.201	3	2026-11-06 07:45:41.201	\N	\N	\N	\N	2026-08-21 07:22:19.929
cfe15c78991c22da8b70da97b	EIS/2026/0043	IN_REPAIR	EXTERNAL	org_eis_01	\N	c86a76adbbe211b162769eda3	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Lenovo	ThinkPad T14	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Screen flickers	PARTS_PENDING	\N	Liquid marks on the board	\N	\N	PROCEED_REPAIR	AWAITING_RESPONSE	Client approved by phone	2026-09-03 04:39:19.732	none	575000.00	1023500.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	10	\N	\N	\N	\N	\N	Battery replacement	none	2026-08-13 13:30:17.314	\N	3	2026-12-03 04:48:06.009	\N	\N	\N	\N	2026-09-04 02:52:55.876
c91cb4c216c9d409cd611b394	EIS/2026/0045	IN_REPAIR	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c49534bf360c86136c6c382b0	c64ae20131c65b256052364d2	OTHER	Samsung	Galaxy Tab A8	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Overheats and switches off	NONE	\N	Storage failing	Storage failing	\N	PROCEED_REPAIR	NONE	\N	2026-08-27 13:05:13.767	none	31500.00	493500.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	2026-09-03 04:56:28.895	EIS/QT/2026/0014	5	\N	\N	\N	\N	\N	Battery replacement	none	2026-08-21 06:48:12.732	\N	\N	\N	\N	\N	\N	\N	2026-09-03 04:56:29.45
c2b22b4f5d39d61e6efbfa621	EIS/2026/0046	COMPLETED	EXTERNAL	org_eis_01	\N	c2bdd2ed47fa5020a4453e424	cc6230b4c67b41bc43d084295	c49534bf360c86136c6c382b0	cd405b7459427b3d334b8b7f4	OTHER	Epson Printer	Epson	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Screen flickers	NONE	\N	Storage failing	Storage failing	\N	PROCEED_REPAIR	NONE	\N	2026-08-25 15:52:34.068	Screen	172500.00	517500.00	f	\N	t	2026-09-07 13:49:45.194	c2fc583a2caf72b9c98439bf1	\N	t	2026-08-30 07:58:41.38	c2fc583a2caf72b9c98439bf1	\N	EIS/INV/2026/0046	2026-08-25 15:55:19.434	\N	\N	\N	\N	4	\N	\N	\N	\N	\N	Board cleaned and dried	Screen	2026-08-21 10:29:00	2026-08-25 15:55:18.604	\N	\N	\N	\N	\N	\N	2026-09-07 13:49:45.194
c2db7076e2f9cebc07a75c724	EIS/2026/0047	COMPLETED	IN_HOUSE	org_eis_01	\N	c72dcb9e9502612b58e4c4590	\N	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Apple		\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Stuck on the logo	OTHER	\N	Battery worn out	\N	\N	PROCEED_REPAIR	NONE	\N	2026-08-25 15:45:51.157	Screen	0.00	232500.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	EIS/INV/2026/0043	2026-08-25 15:47:38.597	\N	\N	\N	\N	2	\N	\N	\N	\N	\N	Charging port replaced	Screen	2026-08-24 13:53:48.98	2026-08-25 15:47:37.673	\N	\N	\N	\N	\N	\N	2026-08-25 15:47:39.126
cfa860bbd94ca0a9a7df8d514	EIS/2026/0048	COMPLETED	\N	org_eis_01	\N	c1338003d0e8745df6354f5c2	\N	c2fc583a2caf72b9c98439bf1	\N	MAC	Apple	MacBook Pro 14	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Stuck on the logo	OTHER	\N	Display connector loose	\N	\N	PROCEED_REPAIR	NONE	\N	2026-08-25 15:40:59.123	Battery	0.00	62000.00	f	\N	f	\N	\N	\N	t	2026-08-25 15:43:41.399	c2fc583a2caf72b9c98439bf1	\N	EIS/INV/2026/0048	2026-08-25 15:43:13.469	t	2026-08-25 15:42:54.75	\N	\N	1	\N	\N	\N	\N	\N	System software installed again	Battery	2026-08-24 15:39:16.811	2026-08-25 15:43:12.582	\N	\N	\N	\N	\N	\N	2026-08-25 15:43:41.532
c8739fbf7205c5cad3c7ca2e7	EIS/2026/0049	COMPLETED	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Dell	Latitude 5420	TEST-SERIAL-74	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Cracked screen, touch still works	NONE	\N	Short circuit near the charging port	Short circuit near the charging port	\N	PROCEED_REPAIR	NONE	\N	2026-08-27 12:59:14.625	Charging port	54000.00	216000.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	EIS/INV/2026/0045	2026-08-27 13:00:25.674	\N	\N	\N	\N	2	\N	\N	\N	\N	\N	BIOS flashed	Charging port	2026-08-25 15:35:39.059	2026-08-27 13:00:10.141	3	2026-11-27 13:00:10.141	\N	\N	\N	\N	2026-08-27 13:07:15.401
c0592284b37749ace879624c5	EIS/2026/0050	DIAGNOSING	\N	org_eis_01	\N	c8241725bbcbc3116ed09dd5f	c51b8a1702e11b36daccf1ff6	c49534bf360c86136c6c382b0	\N	MAC	Apple	iMac 24	\N	\N	Scratches on the lid	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Water spill on the keyboard	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	\N	\N	t	\N	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-09-05 15:11:00	\N	\N	\N	\N	\N	\N	\N	2026-09-05 12:14:07.803
ca92520b6a0b2dbd315c2e470	EIS/2026/0051	RECEIVED	\N	org_eis_01	\N	c86a76adbbe211b162769eda3	\N	c2fc583a2caf72b9c98439bf1	\N	WINDOWS_PC	Asus		\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Battery drains fast	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	\N	\N	t	\N	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-09-07 14:49:58.418	\N	\N	\N	\N	\N	\N	\N	2026-09-07 14:49:58.418
c043652a99bca86cdc5140a01	EIS/2026/0052	RECEIVED	\N	org_eis_01	\N	c1276ab63b947dc8a6251e3c7	\N	c2fc583a2caf72b9c98439bf1	\N	WINDOWS_PC	Asus	Asus	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Does not power on	NONE	\N	\N	\N	\N	\N	NONE	\N	\N	\N	\N	\N	t	\N	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-09-08 09:06:25.804	\N	\N	\N	\N	\N	\N	\N	2026-09-08 09:06:25.804
cb9b63b6ae5f67f5e05c435f5	EIS-4/2026/0003	CLOSED	EXTERNAL	org_eis_01	\N	c29d8730fcdcaf306d325f26b	\N	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	TABLET	Apple	iPad 9	\N	Charger	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Stuck on the logo	UNREPAIRABLE	Waiting for the client to approve the price	\N	Short circuit near the charging port	\N	RETURN_UNREPAIRED	NONE	Client OK with the price	2026-08-28 12:07:04.58	Hinge set	100000.00	0.00	f	0.00	f	\N	\N	\N	t	2026-08-28 12:07:22.348	c2fc583a2caf72b9c98439bf1	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	System software installed again	Hinge set	2026-04-10 14:54:00	\N	\N	\N	\N	\N	\N	2026-08-28 12:07:22.348	2026-08-28 12:07:22.35
cda0e9d8bc83c2b8bde6046b9	EIS-4/2026/0012	COMPLETED	IN_HOUSE	org_eis_01	\N	caa380a9f2fa509cb20443810	\N	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Apple	MacBook Air 13 2019	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Battery drains fast	NONE	\N	Battery worn out	\N	\N	PROCEED_REPAIR	NONE	\N	2026-04-13 16:18:56.934	none	0.00	192000.00	f	\N	f	\N	\N	\N	t	2026-06-03 09:42:57.272	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0012	2026-06-03 09:42:56.866	t	2026-04-13 16:22:19.555	\N	\N	\N	\N	\N	\N	\N	\N	Screen replaced and tested	none	2026-04-13 05:03:18.029	2026-04-13 16:22:37.736	\N	\N	\N	PICKUP	Client's driver	\N	2026-06-03 09:42:57.273
c67cc83fd5a09abac242d3c08	EIS/2026/0041	COMPLETED	EXTERNAL	org_eis_01	\N	ce5df2a3f87857fbf41ccd8d9	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Acer	Aspire 5	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Does not power on	NONE	\N	\N	Liquid marks on the board	\N	\N	NONE	\N	\N	none	406000.00	638000.00	f	\N	t	2026-08-25 16:03:31.432	c2fc583a2caf72b9c98439bf1	\N	t	2026-08-12 13:46:26.653	c2fc583a2caf72b9c98439bf1	\N	EIS/INV/2026/0041	2026-08-10 13:09:45.805	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Battery replacement	none	2026-08-06 16:40:04.841	2026-08-10 13:09:44.826	\N	\N	\N	\N	\N	\N	2026-08-25 16:03:31.433
c96311ea3f4d04118d2c277c5	EIS-4/2026/0026	COMPLETED	EXTERNAL	org_eis_01	\N	c6dc383f7aa2d3d9b24061060	cb78eb5e787d4298c3695ec78	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_IPHONE	Apple	iPhone 13	\N	Case	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Wi-Fi keeps dropping	NONE	\N	Battery worn out	\N	\N	\N	NONE	\N	\N	Charging port	156000.00	420000.00	f	156000.00	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Charging port replaced	Charging port	2026-04-25 17:58:00	2026-04-28 15:01:44.363	\N	\N	\N	\N	\N	\N	2026-04-28 15:02:10.735
cf839db607be00f3a4729e134	EI-2026-0001	IN_REPAIR	EXTERNAL	org_eis_01	\N	c954462ff204d955e2c93da72	c8157ca1526f0575941966c71	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_IPHONE	iPhone	XR Black	TEST-SERIAL-82	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Camera not focusing	NONE	\N	Keyboard membrane damaged	\N	\N	\N	NONE	\N	\N	Fan	270000.00	337500.00	f	0.00	f	\N	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	System software installed again	Fan	2026-05-20 10:56:00	\N	\N	\N	\N	\N	\N	\N	2026-05-26 08:12:13.652
c1e7c748bb76ad8fe1e425b91	EIS/2026/0042	COMPLETED	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c2fc583a2caf72b9c98439bf1	cd405b7459427b3d334b8b7f4	OTHER	Epson Printer	Epson	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	No sound from the speakers	PARTS_PENDING	\N	Short circuit near the charging port	Short circuit near the charging port	\N	PROCEED_REPAIR	NONE	\N	2026-08-13 13:19:49.116	Fan	425000.00	671500.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	EIS/INV/2026/0042	2026-08-13 13:28:01.067	\N	\N	\N	\N	2	\N	\N	\N	\N	\N	System software installed again	Fan	2026-08-13 13:14:27.658	2026-08-13 13:27:36.626	4	2026-12-13 13:22:30.387	\N	\N	\N	\N	2026-08-25 00:19:03.934
cf5dfa7f4db41976260d29d09	EIS-4/2026/0002	COMPLETED	IN_HOUSE	org_eis_01	\N	c990b81d65825ddbeb2f83cc1	\N	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Apple	MacBook Air 13 2019	TEST-SERIAL-84	\N	Cracked back	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Not charging	OTHER	Client will collect tomorrow	Short circuit near the charging port	\N	\N	PROCEED_REPAIR	NONE	\N	2026-04-10 12:14:24.636	Fan	770000.00	1204000.00	f	\N	f	\N	\N	\N	t	2026-06-05 16:08:24.954	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-05 16:08:24.054	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Battery replacement	Fan	2026-04-10 14:50:00	2026-04-24 16:16:39.116	\N	\N	\N	COURIER	Client's driver	\N	2026-06-05 16:08:24.955
cb1ecc3afcc6dfdf84cf068fe	EIS-4/2026/0005	COMPLETED	IN_HOUSE	org_eis_01	\N	c9174907d5308655b11c8335d	\N	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	WINDOWS_PC	Lenovo	ThinkPad T14	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	not powering	NONE	\N	Liquid marks on the board	\N	\N	PROCEED_REPAIR	NONE	\N	2026-04-10 16:02:27.976	Fan	0.00	306000.00	f	\N	f	\N	\N	\N	t	2026-06-05 16:08:59.531	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-05 16:08:58.824	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	BIOS flashed	Fan	2026-04-10 15:03:00	2026-04-10 15:36:39.373	\N	\N	\N	\N	\N	\N	2026-06-05 16:08:59.532
c48a859c64941086c27bcc8f8	EI-2026-0003	COMPLETED	EXTERNAL	org_eis_01	\N	c7b7fdcfd1efb1a59b2372455	cc2f797be3f4a1b08a077b203	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_ANDROID	Samsung	S21	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Stuck on the logo	NONE	\N	Display connector loose	\N	\N	RETURN_UNREPAIRED	NONE	\N	2026-07-30 13:02:23.561	Fan	0.00	0.00	f	247500.00	f	\N	\N	\N	t	2026-05-26 08:17:41.717	c2fc583a2caf72b9c98439bf1	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Battery replacement	Fan	2026-05-25 11:03:00	2026-07-30 13:02:36.71	\N	\N	\N	\N	\N	\N	2026-07-30 13:03:23.035
cca9ed426beb46a7adf07557b	EI-2026-0013	CLOSED	EXTERNAL	org_eis_01	\N	c12d3b51eff0b559c7c777175	c76b790c620d70f05f66413b9	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_IPHONE	iPhone	XR Black	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	No sound from the speakers	UNREPAIRABLE	Waiting for the client to approve the price	No fault found on the board	\N	\N	PROCEED_REPAIR	NONE	Client approved by phone	2026-06-08 14:51:41.525	Screen	770000.00	0.00	f	\N	f	\N	\N	\N	t	2026-06-16 13:18:12.047	c2fc583a2caf72b9c98439bf1	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Charging port replaced	Screen	2026-06-05 16:48:00	\N	\N	\N	\N	\N	\N	2026-06-16 13:18:12.047	2026-06-16 13:18:12.048
cfe9160509e52224264f18bd5	EI-2026-0037	COMPLETED	IN_HOUSE	org_eis_01	\N	c06037c9528391a68477be700	\N	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Mac mini	M2	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Wi-Fi keeps dropping	NONE	\N	Battery worn out	\N	\N	\N	NONE	\N	\N	Charging port	0.00	145000.00	f	\N	f	\N	\N	\N	t	2026-08-02 22:14:54.354	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-7/2026/0037	2026-07-30 12:57:35.762	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	BIOS flashed	Charging port	2026-07-29 14:05:12.49	2026-07-30 12:58:00.915	\N	\N	\N	\N	\N	\N	2026-08-02 22:14:54.428
c92ceb4b72faaf5c5d8c9d99f	EI-2026-0038	COMPLETED	EXTERNAL	org_eis_01	\N	cfd9685d4206a5379aa621286	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	DELL INC	DELL	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Screen flickers	NONE	\N	\N	No fault found on the board	\N	PROCEED_REPAIR	NONE	\N	2026-08-05 15:26:19.279	Fan	54000.00	180000.00	f	\N	f	\N	\N	\N	f	\N	\N	\N	INV-EIS-8/2026/0038	2026-08-05 15:26:45.273	\N	\N	2026-07-29 14:08:44.273	QT-EI-2026-0038	\N	\N	\N	\N	\N	\N	Battery replacement	Fan	2026-07-29 14:05:30.825	2026-08-05 15:26:43.775	3	2026-11-05 15:26:43.775	\N	\N	\N	\N	2026-08-05 15:32:19.533
c23bb3c3bb2f90f0ac5a9f317	EIS/2026/0044	COMPLETED	EXTERNAL	org_eis_01	\N	cab0ab3b30aebe10468233636	c0bd0cd112173678efccc319d	c49534bf360c86136c6c382b0	c13e3c478ba3b2e65b32c4b63	MAC	macbook pro	13inch	\N	\N	Two screws missing	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Keyboard keys not responding	OTHER	\N	\N	Display connector loose	\N	PROCEED_REPAIR	NONE	\N	2026-08-25 15:59:04.904	Charging port	110000.00	165000.00	f	\N	t	2026-08-25 16:02:21.221	c2fc583a2caf72b9c98439bf1	\N	t	2026-08-25 16:01:58.21	c2fc583a2caf72b9c98439bf1	\N	EIS/INV/2026/0044	2026-08-25 16:01:22.231	\N	\N	\N	\N	2	\N	\N	\N	\N	\N	keyboard replacement	Charging port	2026-08-21 09:45:00	2026-08-25 16:01:21.477	\N	\N	\N	\N	\N	\N	2026-08-25 16:02:21.222
ccb27109565e20f16805ab42c	EIS-5/2026/0011	COMPLETED	EXTERNAL	org_eis_01	\N	c5caf6268a1326983baa97dfc	cd4e4339ce89c69debee98498	c5204bfc916eb95e5896b0501	c13e3c478ba3b2e65b32c4b63	MAC	MacBook	Air	TEST-SERIAL-91	\N	Cracked back	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Wi-Fi keeps dropping	NONE	\N	\N	Display connector loose	\N	\N	NONE	\N	\N	Battery	82500.00	209000.00	f	82500.00	t	2026-05-07 16:11:38.606	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-03 05:37:00.158	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0011	2026-06-03 05:36:59.768	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	keyboard replacement	Battery	2026-05-06 13:30:00	2026-05-07 14:37:19.333	\N	\N	\N	PICKUP	\N	\N	2026-06-03 05:37:00.159
cf0af7e6cb6f2c01bb6c0536c	EIS-4/2026/0014	COMPLETED	IN_HOUSE	org_eis_01	\N	c9a32ff74ad0353ddc800deb7	\N	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	TABLET	Epson Printer	Epson	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Not charging	NONE	\N	\N	\N	\N	PROCEED_REPAIR	NONE	Client approved by phone	2026-04-18 22:14:43.507	\N	12000.00	30000.00	f	\N	f	\N	\N	\N	t	2026-05-24 11:30:04.902	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-5/2026/0014	2026-05-10 09:36:05.906	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-04-14 11:27:06.214	2026-05-06 15:09:37.064	\N	\N	\N	DELIVERY	Client sent a rider	\N	2026-05-24 11:30:04.904
c3a5f439f887bc4b350b9e192	EIS-4/2026/0019	COMPLETED	EXTERNAL	org_eis_01	\N	c62d84e1fef84e171ee677f3d	c7dec20756539d7f6fbb2eec2	c5204bfc916eb95e5896b0501	c64ae20131c65b256052364d2	WINDOWS_PC	DELL INC	DELL	\N	Case	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Wi-Fi keeps dropping	NONE	\N	\N	Storage failing	\N	PROCEED_REPAIR	NONE	\N	2026-04-27 09:39:37.068	\N	108500.00	279000.00	f	0.00	t	2026-06-05 15:14:07.386	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-05 15:13:39.22	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0019	2026-06-05 15:13:38.597	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	2026-04-27 11:38:00	2026-04-28 12:58:02.961	\N	\N	\N	PICKUP	Client sent a rider	\N	2026-06-05 15:14:07.387
cf648f037959028291eb52353	EIS-4/2026/0021	COMPLETED	EXTERNAL	org_eis_01	\N	cf2e593be8d486d4b7383a321	\N	c2fc583a2caf72b9c98439bf1	c13e3c478ba3b2e65b32c4b63	MAC	macbook pro	13inch	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Overheats and switches off	NONE	\N	\N	Battery worn out	\N	\N	NONE	\N	\N	Screen	437500.00	812500.00	f	0.00	t	2026-06-05 16:05:55.968	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-05 16:05:45.728	c2fc583a2caf72b9c98439bf1	\N	\N	2026-06-05 16:05:44.858	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Charging port replaced	Screen	2026-04-27 12:05:34.604	2026-05-07 13:51:22.264	\N	\N	\N	PICKUP	Client's driver	\N	2026-06-05 16:05:55.968
c6b287153916ca0c12040fdf7	EIS-4/2026/0022	COMPLETED	EXTERNAL	org_eis_01	\N	cec8dbeea62ab017e7237b219	c70c97f6901b7a5c7e068c3dd	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_IPHONE	iphone	12	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Cracked screen, touch still works	NONE	\N	Storage failing	Storage failing	\N	\N	NONE	\N	\N	Battery	182000.00	308000.00	f	182000.00	t	2026-04-28 13:03:03.555	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-03 09:42:04.877	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0022	2026-06-02 15:41:58.869	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	System software installed again	Battery	2026-04-28 12:39:00.623	2026-04-28 13:03:59.025	\N	\N	\N	PICKUP	Client	\N	2026-06-03 09:42:04.878
ccde22bc80bf04e726e82ffd4	EIS-5/2026/0007	COMPLETED	IN_HOUSE	org_eis_01	\N	cd9a749766011fa9512c3e83e	ca590a97a9a606f3fedd5475c	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Apple		\N	Bag and charger	\N	SOFTWARE	f	f	f	f	f	t	windows installation	t	OTHER	\N	Overheats and switches off	NONE	\N	No fault found on the board	\N	\N	\N	NONE	\N	\N	Fan	0.00	132000.00	f	\N	f	\N	\N	\N	t	2026-06-03 05:31:25.887	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0007	2026-06-03 05:31:24.682	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	keyboard replacement	Fan	2026-05-04 17:02:00	2026-05-04 14:04:13.378	\N	\N	\N	PICKUP	Client's driver	\N	2026-06-03 05:31:25.888
c249f4eb2aace59f19dd6a91a	EIS-5/2026/0008	COMPLETED	IN_HOUSE	org_eis_01	\N	c70b50c96a0aec4d097e869e7	cb778f7f2db45cf343aaa9512	c2fc583a2caf72b9c98439bf1	c5ca26dc2c7772a13faf75d2b	MAC	Apple	MacBook Pro 14	\N	None	\N	SOFTWARE	t	f	t	t	f	f	\N	t	OPEN_SOURCE	\N	not powering	NONE	\N	Keyboard membrane damaged	\N	\N	\N	NONE	\N	\N	Hinge set	0.00	82500.00	f	\N	f	\N	\N	\N	t	2026-06-03 05:38:34.681	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0008	2026-06-03 05:38:34.246	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	System software installed again	Hinge set	2026-05-04 17:09:00	2026-05-05 10:55:55.032	\N	\N	\N	DELIVERY	Client's driver	\N	2026-06-03 05:38:34.682
c26449d2191b6ba811201f3fa	EIS-5/2026/0009	COMPLETED	EXTERNAL	org_eis_01	\N	cedf12c4efee30a4fdd530b9d	c9ca90cf59816544be534d0c1	c2fc583a2caf72b9c98439bf1	c13e3c478ba3b2e65b32c4b63	MAC	Apple	MacBook Air 13 2019	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Overheats and switches off	NONE	\N	\N	Keyboard membrane damaged	\N	\N	NONE	\N	\N	Screen	0.00	247500.00	f	0.00	t	2026-06-01 13:16:46.083	c2fc583a2caf72b9c98439bf1	\N	t	2026-08-06 20:22:10.7	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0009	2026-06-01 13:18:27.66	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	keyboard replacement	Screen	2026-05-04 17:13:00	2026-05-30 13:58:59.939	\N	\N	\N	PICKUP	Client sent a rider	\N	2026-08-06 20:22:10.78
c9c2bf77857d1174dba31acd1	EIS-5/2026/0010	COMPLETED	EXTERNAL	org_eis_01	\N	c0ccbd330d03fadbde7a6b711	c98d97ebc950b000ec8262a09	c2fc583a2caf72b9c98439bf1	ce7d59fb9d48e6b62a4abeafd	PHONE_IPHONE	Apple	iPhone 14 Plus	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Broken hinges	NONE	\N	Battery worn out	\N	\N	\N	NONE	\N	\N	none	54250.00	139500.00	f	0.00	t	2026-05-05 15:22:22.902	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-03 10:14:38.587	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0010	2026-06-03 05:37:42.605	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	keyboard replacement	none	2026-05-04 17:20:00	2026-05-04 14:22:40.115	\N	\N	\N	DELIVERY	Client's driver	\N	2026-06-03 10:14:38.588
c96c74d8bae75594035429203	EIS-4/2026/0001	COMPLETED	EXTERNAL	org_eis_01	\N	c28da01329ba212472103b99d	\N	c2fc583a2caf72b9c98439bf1	c64ae20131c65b256052364d2	WINDOWS_PC	Acer	Aspire 5	\N	\N	\N	HARDWARE	f	f	f	f	f	f	\N	f	\N	\N	Overheats and switches off	NONE	\N	\N	Battery worn out	\N	PROCEED_REPAIR	NONE	Client OK with the price	2026-04-10 15:49:35.096	Battery	52000.00	97500.00	f	0.00	t	2026-04-13 16:24:25.902	c2fc583a2caf72b9c98439bf1	\N	t	2026-06-03 05:41:32.922	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-6/2026/0001	2026-06-03 05:41:32.337	\N	\N	\N	\N	1-2 hours	60	120	ESTIMATED	\N	\N	\N	\N	2026-04-10 11:40:09.245	2026-04-13 16:24:43.687	\N	\N	\N	DELIVERY	Client	\N	2026-06-03 05:41:32.923
c819913863ac795d96f7dfb89	EIS-5/2026/0017	COMPLETED	\N	org_eis_01	\N	c38f4c5765b0eb8d7ea354dc8	c1c14f901f4a97d894a94209c	c49534bf360c86136c6c382b0	\N	WINDOWS_PC	HP	ProBook 450 G8	\N	\N	\N	SOFTWARE	f	f	f	f	f	f	Office install	t	OPEN_SOURCE	\N	Overheats and switches off	NONE	\N	Liquid marks on the board	\N	\N	PROCEED_REPAIR	NONE	\N	2026-05-12 08:32:32.223	Charging port	0.00	138000.00	f	\N	f	\N	\N	\N	t	2026-06-01 13:14:40.833	c2fc583a2caf72b9c98439bf1	\N	INV-EIS-5/2026/0017	2026-05-29 20:37:10.852	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Fan cleaned, thermal paste renewed	Charging port	2026-05-11 12:09:00	2026-05-12 08:31:03.844	\N	\N	\N	DELIVERY	Client	\N	2026-06-01 13:14:40.834
\.


--
-- Data for Name: JobAssignmentHistory; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."JobAssignmentHistory" (id, "orgId", "jobId", "assignedToId", "assignedById", "assignmentType", "startedAt", "endedAt", note) FROM stdin;
\.


--
-- Data for Name: JobStatusHistory; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."JobStatusHistory" (id, "orgId", "jobId", "fromStatus", "toStatus", reason, "changedById", "changedAt", "metadataJson") FROM stdin;
c62b5a67364e92deb18a58926	org_eis_01	c06442ebe29aff221dfc1495f	READY_FOR_PICKUP	CLOSED	\N	c2fc583a2caf72b9c98439bf1	2026-08-02 09:51:06.975	\N
c79663784d39f06f8a8b36075	org_eis_01	c119f198ea1cbc26ca2da7f46	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-04 21:13:10.244	\N
c9b62c9d6bd7134318f659b6d	org_eis_01	c4959fdd7db328005c4ffc3be	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 15:20:43.672	\N
cab873ad358e05c4c1c1e0f94	org_eis_01	c4959fdd7db328005c4ffc3be	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 15:21:21.873	\N
c5d9dec560c75b32f3c9dbb93	org_eis_01	c92ceb4b72faaf5c5d8c9d99f	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 15:26:49.989	\N
c80ffa2f0ac303d5fff0f0a86	org_eis_01	cbdda512169510427740291f0	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 15:34:55.437	\N
c4e63ac71a16798f776eff0e8	org_eis_01	cbdda512169510427740291f0	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 15:35:28.701	\N
caa88f9374ade3626e4477a0f	org_eis_01	c541dd6fc77965dc63d0fa9dd	IN_REPAIR	WAITING_FOR_PARTS	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 15:39:10.14	\N
cc8d8224031b7f2413ae73789	org_eis_01	c541dd6fc77965dc63d0fa9dd	WAITING_FOR_PARTS	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 15:40:27.298	\N
c72e6dac4afa814b73b522c8f	org_eis_01	c541dd6fc77965dc63d0fa9dd	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 15:41:30.968	\N
c5ed02a11e204757264e81127	org_eis_01	c3c30a3f03416d2e60fc382ee	DIAGNOSING	REFERRED	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 15:48:52.679	\N
cc0719a5d8a4951876d802f1f	org_eis_01	c3c30a3f03416d2e60fc382ee	REFERRED	IN_EXTERNAL_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 15:53:46.063	\N
c78705afe1ccb9c0ce18336f7	org_eis_01	c3c30a3f03416d2e60fc382ee	IN_EXTERNAL_REPAIR	RETURNED_FROM_EXTERNAL	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 15:59:44.626	\N
c14ab2d1cdc66ec5805d800aa	org_eis_01	c3c30a3f03416d2e60fc382ee	RETURNED_FROM_EXTERNAL	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 16:00:01.203	\N
ca1436c95cda56e670f444086	org_eis_01	c3c30a3f03416d2e60fc382ee	IN_REPAIR	WAITING_FOR_PARTS	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 16:00:23.519	\N
cbd9d2676dc91888360fce515	org_eis_01	c9c3706f32738cb05caa0e252	IN_REPAIR	WAITING_FOR_PARTS	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 16:06:22.832	\N
c0513bae2a8dcae0b2c7ccb40	org_eis_01	c9c3706f32738cb05caa0e252	WAITING_FOR_PARTS	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 16:07:43.96	\N
c81eeaa60a670f4de5fd91f58	org_eis_01	c9c3706f32738cb05caa0e252	IN_REPAIR	WAITING_FOR_PARTS	\N	c2fc583a2caf72b9c98439bf1	2026-08-05 16:08:06.533	\N
cdb6bce99b6dcc7f1e59179c1	org_eis_01	c9e2ca83eaec22aa64cd46ced	RECEIVED	DIAGNOSING	\N	c2fc583a2caf72b9c98439bf1	2026-08-06 07:42:52.104	\N
cca715c94ecb3a39196f18227	org_eis_01	c9e2ca83eaec22aa64cd46ced	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-06 07:43:19.776	\N
c09267fec68155d861e9a3b61	org_eis_01	c9e2ca83eaec22aa64cd46ced	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-06 07:45:49.101	\N
c0f20331d2778dcca27933d4b	org_eis_01	c67cc83fd5a09abac242d3c08	RECEIVED	DIAGNOSING	\N	c2fc583a2caf72b9c98439bf1	2026-08-06 16:45:55.063	\N
cb2e3f863f074aacd5b6db519	org_eis_01	c67cc83fd5a09abac242d3c08	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-10 07:37:25.412	\N
cfcdd7b16845d4625054db414	org_eis_01	c67cc83fd5a09abac242d3c08	IN_REPAIR	READY_FOR_PICKUP	\N	c2fc583a2caf72b9c98439bf1	2026-08-10 07:37:46.569	\N
c7ab9099da42ba10114dc7ee1	org_eis_01	c9c3706f32738cb05caa0e252	WAITING_FOR_PARTS	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-10 07:38:48.664	\N
c81aef79cc135d3824f2bf74d	org_eis_01	c9c3706f32738cb05caa0e252	IN_REPAIR	READY_FOR_PICKUP	\N	c2fc583a2caf72b9c98439bf1	2026-08-10 07:39:26.835	\N
c755af9980a836ec372719666	org_eis_01	c67cc83fd5a09abac242d3c08	READY_FOR_PICKUP	COMPLETED	\N	c5204bfc916eb95e5896b0501	2026-08-10 13:09:50.502	\N
c1f74cc8dd6ea15c343065f27	org_eis_01	c80a10da6cea843a237b6e844	READY_FOR_PICKUP	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-12 13:44:56.841	\N
c28e3230e95e6499280e4a148	org_eis_01	c9c3706f32738cb05caa0e252	READY_FOR_PICKUP	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-12 20:31:56.873	\N
ca4f216547247f1d95a36cbd2	org_eis_01	c1e7c748bb76ad8fe1e425b91	RECEIVED	DIAGNOSING	\N	c2fc583a2caf72b9c98439bf1	2026-08-13 13:20:19.928	\N
cfa11f7fd34e395f94cf4ac8b	org_eis_01	c1e7c748bb76ad8fe1e425b91	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-13 13:20:38.078	\N
cf99f2eac20f09e28bce680e0	org_eis_01	c1e7c748bb76ad8fe1e425b91	IN_REPAIR	WAITING_FOR_PARTS	\N	c2fc583a2caf72b9c98439bf1	2026-08-13 13:22:02.937	\N
cb3a4796a920ee2a39f215463	org_eis_01	c1e7c748bb76ad8fe1e425b91	WAITING_FOR_PARTS	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-13 13:27:25.474	\N
c3e09d9aab7298f5e86233dc7	org_eis_01	c1e7c748bb76ad8fe1e425b91	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-13 13:27:41.54	\N
c012cc38a8ec09ab596b54f6e	org_eis_01	cfe15c78991c22da8b70da97b	RECEIVED	DIAGNOSING	\N	c2fc583a2caf72b9c98439bf1	2026-08-13 13:31:10.899	\N
ce891a3370c985657b9725a6a	org_eis_01	c8739fbf7205c5cad3c7ca2e7	RECEIVED	DIAGNOSING	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:36:00.936	\N
c38d5baa0f4a635b7ab81ab50	org_eis_01	c8739fbf7205c5cad3c7ca2e7	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:37:00.316	\N
c58bb07db7f63bb301dc3519f	org_eis_01	cfa860bbd94ca0a9a7df8d514	RECEIVED	DIAGNOSING	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:42:02.742	\N
c489aab46cb93d10d2cae830a	org_eis_01	cfa860bbd94ca0a9a7df8d514	DIAGNOSING	REFERRED	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:42:17.232	\N
c85237d988b94100498d51a0d	org_eis_01	cfa860bbd94ca0a9a7df8d514	REFERRED	AWAITING_APPROVAL	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:42:42.263	\N
c9c614615bd29c69aee3d5a95	org_eis_01	cfa860bbd94ca0a9a7df8d514	AWAITING_APPROVAL	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:42:57.496	\N
c01310ae2fc8893a3244a8689	org_eis_01	cfa860bbd94ca0a9a7df8d514	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:43:17.229	\N
ceb2d73e37b1757249eaf1a48	org_eis_01	c2db7076e2f9cebc07a75c724	RECEIVED	DIAGNOSING	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:46:03.795	\N
ca160034ef814585a1300ba64	org_eis_01	c2db7076e2f9cebc07a75c724	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:46:16.441	\N
cc175c2f6a5a0293b3c8023dc	org_eis_01	c2db7076e2f9cebc07a75c724	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:47:41.459	\N
cc6b3e158f6211f8833b7493b	org_eis_01	c2b22b4f5d39d61e6efbfa621	RECEIVED	DIAGNOSING	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:53:03.329	\N
cd9fba4c56c6df7ed3f44b35d	org_eis_01	c2b22b4f5d39d61e6efbfa621	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:53:19.261	\N
cc9c154a129338cf1b8c02cf6	org_eis_01	c2b22b4f5d39d61e6efbfa621	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:55:23.076	\N
cb46e4b32a9b66c87a1234080	org_eis_01	c23bb3c3bb2f90f0ac5a9f317	RECEIVED	DIAGNOSING	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:59:18.725	\N
c4566f40c1512709931c54644	org_eis_01	c23bb3c3bb2f90f0ac5a9f317	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 15:59:34.418	\N
cd6ff9a97f58df158035d6338	org_eis_01	c23bb3c3bb2f90f0ac5a9f317	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-25 16:01:25.245	\N
c36dfb447cddf3b619ba601aa	org_eis_01	c8739fbf7205c5cad3c7ca2e7	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-27 13:00:17	\N
ceb40366a3b2f9aae0bf7f538	org_eis_01	c91cb4c216c9d409cd611b394	RECEIVED	DIAGNOSING	\N	c2fc583a2caf72b9c98439bf1	2026-08-27 13:01:32.622	\N
c684e597828903d3f9ff5d623	org_eis_01	c91cb4c216c9d409cd611b394	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-27 13:03:13.26	\N
c11745739be3fc46b56d034a3	org_eis_01	c91cb4c216c9d409cd611b394	IN_REPAIR	WAITING_FOR_PARTS	\N	c2fc583a2caf72b9c98439bf1	2026-08-27 13:05:37.274	\N
c9985d7874483f99427bd1e38	org_eis_01	cb9b63b6ae5f67f5e05c435f5	IN_REPAIR	CLOSED	\N	c2fc583a2caf72b9c98439bf1	2026-08-28 12:07:26.118	\N
cb6f40b9c15c0c0c8daeb068d	org_eis_01	c0a9cadc710b7606607d7d560	IN_REPAIR	COMPLETED	\N	c2fc583a2caf72b9c98439bf1	2026-08-28 12:09:09.893	\N
c6157bf3fb1b4f5dde055f97f	org_eis_01	c1c52410a59f81d8b9f465d31	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-28 12:10:40.18	\N
c692f6fdf8eae691fc8fab0ad	org_eis_01	cfe15c78991c22da8b70da97b	DIAGNOSING	IN_REPAIR	\N	c2fc583a2caf72b9c98439bf1	2026-08-31 15:49:49.524	\N
c93d7aab31f6ec86818fd3f88	org_eis_01	cfe15c78991c22da8b70da97b	IN_REPAIR	WAITING_FOR_PARTS	\N	c2fc583a2caf72b9c98439bf1	2026-09-03 04:46:30.452	\N
c43326958cc402d61fcb8b348	org_eis_01	c0592284b37749ace879624c5	RECEIVED	DIAGNOSING	\N	c49534bf360c86136c6c382b0	2026-09-05 12:14:10.758	\N
\.


--
-- Data for Name: JournalEntry; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."JournalEntry" (id, "orgId", "entryNumber", date, description, reference, status, "totalAmount", "createdById", "postedAt", "createdAt", "updatedAt") FROM stdin;
cded2de56b61e3e42d06ebcfd	org_eis_01	JE-2026-0001	2026-08-06 11:14:47.069	Payment received (receipt EIS/RCT/2026/0002)	pay:c8b935b9bedc52bb1c45ba0c4	POSTED	435000.00	c5204bfc916eb95e5896b0501	2026-08-06 11:14:47.344	2026-08-06 11:14:47.345	2026-08-06 11:14:47.345
c802c2b6799166391567378c9	org_eis_01	JE-2026-0002	2026-08-06 20:22:10.044	Payment received (receipt EIS/RCT/2026/0003)	pay:c20e1548245e36a25dad4b054	POSTED	225000.00	c2fc583a2caf72b9c98439bf1	2026-08-06 20:22:10.194	2026-08-06 20:22:10.195	2026-08-06 20:22:10.195
c46f2b23e137cb9bb3de8fb05	org_eis_01	JE-2026-0003	2026-08-07 16:40:25.381	Payment received (receipt EIS/RCT/2026/0004)	pay:c065ef446879f704de9d19cb9	POSTED	2382.00	c2fc583a2caf72b9c98439bf1	2026-08-07 16:40:25.512	2026-08-07 16:40:25.513	2026-08-07 16:40:25.513
cbb1511d9a75f1a9d67bb9729	org_eis_01	JE-2026-0004	2026-08-12 13:44:06.037	Payment received (receipt EIS/RCT/2026/0005)	pay:c8bf065ad174a9f3b373a44d5	POSTED	270000.00	c2fc583a2caf72b9c98439bf1	2026-08-12 13:44:06.158	2026-08-12 13:44:06.159	2026-08-12 13:44:06.159
c3c4cf854f2debd6cecc328b5	org_eis_01	JE-2026-0005	2026-08-12 13:46:26.114	Payment received (receipt EIS/RCT/2026/0006)	pay:cc3b529afbcdefbf1c7331a23	POSTED	638000.00	c2fc583a2caf72b9c98439bf1	2026-08-12 13:46:26.241	2026-08-12 13:46:26.242	2026-08-12 13:46:26.242
cdee5b434c0062d6eae1208e7	org_eis_01	JE-2026-0006	2026-08-18 18:35:01.705	Payment received (receipt EIS/RCT/2026/0007)	pay:c4204ac7456fec2ea378ec461	POSTED	4068000.00	c5204bfc916eb95e5896b0501	2026-08-18 18:35:01.842	2026-08-18 18:35:01.843	2026-08-18 18:35:01.843
c3fbe66343cf3e8ba7f927828	org_eis_01	JE-2026-0007	2026-08-18 18:38:11.911	Payment received (receipt EIS/RCT/2026/0008)	pay:c360790fc049d93f09e82e98e	POSTED	69000.00	c5204bfc916eb95e5896b0501	2026-08-18 18:38:12.048	2026-08-18 18:38:12.049	2026-08-18 18:38:12.049
ca4de0844d35f0197deed967a	org_eis_01	JE-2026-0008	2026-08-18 18:39:19.007	Payment received (receipt EIS/RCT/2026/0009)	pay:c250c51ac67eb80ac56b30d21	POSTED	124000.00	c5204bfc916eb95e5896b0501	2026-08-18 18:39:19.129	2026-08-18 18:39:19.131	2026-08-18 18:39:19.131
cde5d2fd6cf5548df5aeaf3c0	org_eis_01	JE-2026-0009	2026-08-18 18:45:38.703	Payment received (receipt EIS/RCT/2026/0010)	pay:c2f817a4f106450f8436309d9	POSTED	110000.00	c5204bfc916eb95e5896b0501	2026-08-18 18:45:38.841	2026-08-18 18:45:38.842	2026-08-18 18:45:38.842
c4825fa60bd1b05d6a07533db	org_eis_01	JE-2026-0010	2026-08-18 18:47:12.29	Payment received (receipt EIS/RCT/2026/0011)	pay:cb730cf263c37972dce1b648d	POSTED	499500.00	c5204bfc916eb95e5896b0501	2026-08-18 18:47:12.452	2026-08-18 18:47:12.453	2026-08-18 18:47:12.453
caf931c3a87c56a0ea440ce74	org_eis_01	JE-2026-0011	2026-08-18 18:47:41.829	Payment received (receipt EIS/RCT/2026/0012)	pay:cc3b399152c4b4809fbd6895e	POSTED	2811.00	c5204bfc916eb95e5896b0501	2026-08-18 18:47:41.973	2026-08-18 18:47:41.974	2026-08-18 18:47:41.974
c53d789dc2098cb28e01b80d6	org_eis_01	JE-2026-0012	2026-08-21 07:18:33.824	Payment received (receipt EIS/RCT/2026/0013)	pay:c51e1ca87c93d7102c699e8da	POSTED	11500.00	c49534bf360c86136c6c382b0	2026-08-21 07:18:33.96	2026-08-21 07:18:33.961	2026-08-21 07:18:33.961
ca773cef374b034e1c364e881	org_eis_01	JE-2026-0013	2026-08-21 07:22:19.372	Payment received (receipt EIS/RCT/2026/0014)	pay:c1249c3a06431bc764ed7188c	POSTED	899750.00	c2fc583a2caf72b9c98439bf1	2026-08-21 07:22:19.497	2026-08-21 07:22:19.499	2026-08-21 07:22:19.499
cd7508e9a340b17a4925c060c	org_eis_01	JE-2026-0014	2026-08-21 07:42:58.972	Payment received (receipt EIS/RCT/2026/0015)	pay:c3ebdd6f9bd9c34c176faa594	POSTED	39600000.00	c2fc583a2caf72b9c98439bf1	2026-08-21 07:42:59.113	2026-08-21 07:42:59.114	2026-08-21 07:42:59.114
ce986a741696a8acf3c106531	org_eis_01	JE-2026-0015	2026-08-21 15:18:13.555	Payment received (receipt EIS/RCT/2026/0016)	pay:c4f57368359426caf8cf5f6f7	POSTED	136000.00	c49534bf360c86136c6c382b0	2026-08-21 15:18:13.678	2026-08-21 15:18:13.679	2026-08-21 15:18:13.679
c10471f42cbdea9baadd97bd9	org_eis_01	JE-2026-0016	2026-08-21 15:21:07.035	Payment received (receipt EIS/RCT/2026/0017)	pay:cab8e3ac967a2298bc1dcaadf	POSTED	40000.00	c49534bf360c86136c6c382b0	2026-08-21 15:21:07.162	2026-08-21 15:21:07.163	2026-08-21 15:21:07.163
ca53139b93823dc413d273682	org_eis_01	JE-2026-0017	2026-08-21 15:22:21.995	Payment received (receipt EIS/RCT/2026/0018)	pay:c2a63496ddcee79a4ba44a68b	POSTED	13000.00	c49534bf360c86136c6c382b0	2026-08-21 15:22:22.128	2026-08-21 15:22:22.129	2026-08-21 15:22:22.129
c6b9d9a1e2addc5048dd57dc9	org_eis_01	JE-2026-0018	2026-08-21 15:48:18.273	Payment received (receipt EIS/RCT/2026/0019)	pay:ce4edb0424d18dc5f97200b20	POSTED	12000.00	c49534bf360c86136c6c382b0	2026-08-21 15:48:18.412	2026-08-21 15:48:18.413	2026-08-21 15:48:18.413
c6a16f6857c3193acf5b3771d	org_eis_01	JE-2026-0019	2026-08-22 09:07:06.298	Payment received (receipt EIS/RCT/2026/0020)	pay:c2046ae3fb1f62fbd43c297a1	POSTED	160000.00	c49534bf360c86136c6c382b0	2026-08-22 09:07:06.44	2026-08-22 09:07:06.44	2026-08-22 09:07:06.44
cb9eb72fabe728a34fe1eaf32	org_eis_01	JE-2026-0020	2026-08-25 15:43:40.831	Payment received (receipt EIS/RCT/2026/0021)	pay:cf508a436ff11b5f67594373e	POSTED	62000.00	c2fc583a2caf72b9c98439bf1	2026-08-25 15:43:40.964	2026-08-25 15:43:40.965	2026-08-25 15:43:40.965
c17673db17eb9b0790b7d1f0b	org_eis_01	JE-2026-0021	2026-08-25 15:47:19.706	Payment received (receipt EIS/RCT/2026/0022)	pay:c44e533d77f06743284f8b1dd	POSTED	155000.00	c2fc583a2caf72b9c98439bf1	2026-08-25 15:47:19.838	2026-08-25 15:47:19.839	2026-08-25 15:47:19.839
cd3a12c03af9f8ac9d02697f9	org_eis_01	JE-2026-0022	2026-08-25 16:01:57.638	Payment received (receipt EIS/RCT/2026/0023)	pay:ce835a4b98222bdda3b0e1264	POSTED	165000.00	c2fc583a2caf72b9c98439bf1	2026-08-25 16:01:57.781	2026-08-25 16:01:57.782	2026-08-25 16:01:57.782
c205182b6ea96d32feb64ca40	org_eis_01	JE-2026-0023	2026-08-25 16:02:20.899	Journal entry	techpay:c3d2e161a285832e1b6164b6b	POSTED	110000.00	c2fc583a2caf72b9c98439bf1	2026-08-25 16:02:21.028	2026-08-25 16:02:21.029	2026-08-25 16:02:21.029
cae335e0f0008acf4e777ba03	org_eis_01	JE-2026-0024	2026-08-25 16:03:31.068	Journal entry	techpay:c212eae97e5ae2d4b7cd86ada	POSTED	406000.00	c2fc583a2caf72b9c98439bf1	2026-08-25 16:03:31.206	2026-08-25 16:03:31.207	2026-08-25 16:03:31.207
ca7fe04b974c2c0be8e1	org_eis_01	JE-BF-0026	2026-06-05 00:00:00	Expense EXP-2026-0002 — Delivery fees (backfill)	expense:c4a181fefab6990a12823a91a	POSTED	1402500.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:05.839	2026-08-26 13:23:05.839	2026-08-26 13:23:05.839
c1215b1b13f01d7d555c	org_eis_01	JE-BF-0027	2026-06-04 00:00:00	Expense EXP-2026-0003 — Shop rent (backfill)	expense:cd86acc49823ec84c6bd0b5b1	POSTED	875000.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:07.133	2026-08-26 13:23:07.133	2026-08-26 13:23:07.133
c3ab5083c198f1e6d34c	org_eis_01	JE-BF-0030	2026-06-05 00:00:00	Expense EXP-2026-0006 — Internet bundle (backfill)	expense:c12ad598c3e4d36648d59881f	POSTED	56000.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:12.624	2026-08-26 13:23:12.624	2026-08-26 13:23:12.624
c6d38cfe75ccb4f6cbb0	org_eis_01	JE-BF-0031	2026-06-05 00:00:00	Expense EXP-2026-0007 — Generator fuel (backfill)	expense:c4b615b1d9bef2c864f58c7be	POSTED	22750.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:13.912	2026-08-26 13:23:13.912	2026-08-26 13:23:13.912
cf50f85b9fa599a72bd6	org_eis_01	JE-BF-0032	2026-06-01 00:00:00	Expense EXP-2026-0008 — Staff lunch (backfill)	expense:c70eb63c782e382ef433791d9	POSTED	93000.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:16.519	2026-08-26 13:23:16.519	2026-08-26 13:23:16.519
c414e30ebe0f9f602c63	org_eis_01	JE-BF-0034	2026-06-01 00:00:00	Expense EXP-2026-0010 — Cleaning (backfill)	expense:cb11b55ea2f65a407d2ad1f2f	POSTED	34000.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:18.96	2026-08-26 13:23:18.96	2026-08-26 13:23:18.96
cf4c1c59cce12a1d94ac	org_eis_01	JE-BF-0035	2026-06-05 00:00:00	Expense EXP-2026-0011 — Staff allowance (backfill)	expense:caf03da29f4743a163eb88742	POSTED	55000.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:21.737	2026-08-26 13:23:21.737	2026-08-26 13:23:21.737
c4a87057987a4b27061f	org_eis_01	JE-BF-0037	2026-06-09 00:00:00	Expense EXP-2026-0013 — Stationery (backfill)	expense:c674873f7db1dbded71443ecf	POSTED	82500.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:24.385	2026-08-26 13:23:24.385	2026-08-26 13:23:24.385
c270879fabb16e2af7fe	org_eis_01	JE-BF-0038	2026-06-09 00:00:00	Expense EXP-2026-0014 — Transport to supplier (backfill)	expense:c42cb735d8a8999ce7244eb27	POSTED	407650.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:25.68	2026-08-26 13:23:25.68	2026-08-26 13:23:25.68
cbd52bcde0ee190e0468a7201	org_eis_01	JE-2026-0025	2026-08-27 13:10:29.647	Payment received (receipt EIS/RCT/2026/0024)	pay:cc8187408ccee8dcf8ea5186e	POSTED	945500.00	c2fc583a2caf72b9c98439bf1	2026-08-27 13:10:29.783	2026-08-27 13:10:29.784	2026-08-27 13:10:29.784
ce01be9538dbcfa70bf1bb5d6	org_eis_01	JE-2026-0026	2026-08-27 13:11:01.098	Journal entry	techpay:cc7ecc8841c7980514c67234b	POSTED	356500.00	c2fc583a2caf72b9c98439bf1	2026-08-27 13:11:01.231	2026-08-27 13:11:01.232	2026-08-27 13:11:01.232
ca69b5b4c65e9b01dc822332c	org_eis_01	JE-2026-0027	2026-08-28 12:09:37.966	Payment received (receipt EIS/RCT/2026/0025)	pay:c88c96e27ded28ae93c2b7207	POSTED	320000.00	c2fc583a2caf72b9c98439bf1	2026-08-28 12:09:38.104	2026-08-28 12:09:38.105	2026-08-28 12:09:38.105
ce62de81872e85a21778f0b83	org_eis_01	JE-2026-0028	2026-08-28 15:27:19.28	Payment received (receipt EIS/RCT/2026/0026)	pay:c0d82c9555b967fa6a32fda1f	POSTED	450000.00	c2fc583a2caf72b9c98439bf1	2026-08-28 15:27:19.422	2026-08-28 15:27:19.423	2026-08-28 15:27:19.423
c136eccf8e1a8bf98da0f7a9d	org_eis_01	JE-2026-0029	2026-08-28 15:36:31.584	Payment received (receipt EIS/RCT/2026/0027)	pay:cb845b03f753f11ee753afb65	POSTED	82500.00	c2fc583a2caf72b9c98439bf1	2026-08-28 15:36:31.731	2026-08-28 15:36:31.732	2026-08-28 15:36:31.732
c1ec59f01d27eadfcb5eaf62a	org_eis_01	JE-2026-0030	2026-08-28 17:57:23.869	Payment received (receipt EIS/RCT/2026/0028)	pay:c223e904d3f12f9bc37de1b27	POSTED	2196000.00	c2fc583a2caf72b9c98439bf1	2026-08-28 17:57:24.032	2026-08-28 17:57:24.033	2026-08-28 17:57:24.033
cfe0b6411965f386d407ca8f6	org_eis_01	JE-2026-0031	2026-08-30 07:18:51.023	Payment received (receipt EIS/RCT/2026/0029)	pay:c5c3e556e9dfa9c82d775f110	POSTED	617500.00	c2fc583a2caf72b9c98439bf1	2026-08-30 07:18:51.16	2026-08-30 07:18:51.161	2026-08-30 07:18:51.161
cd88f6f3900be9ac07d4b2973	org_eis_01	JE-2026-0032	2026-08-30 07:20:24.436	Payment received (receipt EIS/RCT/2026/0030)	pay:c6a434c2a82cb19f61a1bd7f0	POSTED	292500.00	c2fc583a2caf72b9c98439bf1	2026-08-30 07:20:24.568	2026-08-30 07:20:24.569	2026-08-30 07:20:24.569
c5571eabb3ee39efc689afca2	org_eis_01	JE-2026-0033	2026-08-30 07:51:17.181	Journal entry	refund:c8bed8dff385c5f231bb8b2e5	POSTED	652500.00	c2fc583a2caf72b9c98439bf1	2026-08-30 07:51:17.318	2026-08-30 07:51:17.319	2026-08-30 07:51:17.319
c0925e670bbec6e8fb5f200d0	org_eis_01	JE-2026-0034	2026-08-30 07:56:17.284	Journal entry	pay:c6a434c2a82cb19f61a1bd7f0:reversal	POSTED	292500.00	c2fc583a2caf72b9c98439bf1	2026-08-30 07:56:17.406	2026-08-30 07:56:17.408	2026-08-30 07:56:17.408
c40f9b4f59c0ae8ba3a63441f	org_eis_01	JE-2026-0035	2026-08-30 07:56:45.32	Journal entry	refund:c8bed8dff385c5f231bb8b2e5:reversal	POSTED	652500.00	c2fc583a2caf72b9c98439bf1	2026-08-30 07:56:45.444	2026-08-30 07:56:45.446	2026-08-30 07:56:45.446
cd1d95e590c1fdf20d06a74c8	org_eis_01	JE-2026-0036	2026-08-30 07:57:49.902	Journal entry	pay:c5c3e556e9dfa9c82d775f110:reversal	POSTED	617500.00	c2fc583a2caf72b9c98439bf1	2026-08-30 07:57:50.044	2026-08-30 07:57:50.045	2026-08-30 07:57:50.045
ca67aa94ddc797a9070c63d62	org_eis_01	JE-2026-0037	2026-08-30 07:58:40.761	Payment received (receipt EIS/RCT/2026/0031)	pay:cc9b295a21cf08a3470b96edd	POSTED	517500.00	c2fc583a2caf72b9c98439bf1	2026-08-30 07:58:40.925	2026-08-30 07:58:40.926	2026-08-30 07:58:40.926
cdf3db87759ff2927ad2de6ff	org_eis_01	JE-2026-0038	2026-08-30 08:02:21.629	Payment received (receipt EIS/RCT/2026/0032)	pay:c6feb688a63861c0af45b50fd	POSTED	155000.00	c2fc583a2caf72b9c98439bf1	2026-08-30 08:02:21.757	2026-08-30 08:02:21.758	2026-08-30 08:02:21.758
c7cacb0fc47624739a8eb0802	org_eis_01	JE-2026-0039	2026-08-30 08:04:00.154	Payment received (receipt EIS/RCT/2026/0033)	pay:c81009321c013ee0184ac29d4	POSTED	60000.00	c2fc583a2caf72b9c98439bf1	2026-08-30 08:04:00.286	2026-08-30 08:04:00.287	2026-08-30 08:04:00.287
c5e366b3fb8c38bf661496c84	org_eis_01	JE-2026-0040	2026-09-05 13:08:40.437	Payment received (receipt EIS/RCT/2026/0034)	pay:cfcb27ad31bb127be1c623c41	POSTED	43500.00	c49534bf360c86136c6c382b0	2026-09-05 13:08:40.574	2026-09-05 13:08:40.575	2026-09-05 13:08:40.575
c91763b7963424f421b7c8f07	org_eis_01	JE-2026-0041	2026-09-05 13:09:10.881	Payment received (receipt EIS/RCT/2026/0035)	pay:c8e7b720afb36cd409abd9915	POSTED	160000.00	c49534bf360c86136c6c382b0	2026-09-05 13:09:11.018	2026-09-05 13:09:11.019	2026-09-05 13:09:11.019
cfc75eab416f3d765cb7f907e	org_eis_01	JE-2026-0042	2026-09-05 13:09:39.274	Payment received (receipt EIS/RCT/2026/0036)	pay:cb467afaec9b6a6d1c4515e12	POSTED	216000.00	c49534bf360c86136c6c382b0	2026-09-05 13:09:39.411	2026-09-05 13:09:39.411	2026-09-05 13:09:39.411
c681494a84cb27221fc7ba4ed	org_eis_01	JE-2026-0043	2026-09-05 13:29:09.574	Payment received (receipt EIS/RCT/2026/0037)	pay:c41eb9747e26a19f8e6b4b794	POSTED	99000.00	c49534bf360c86136c6c382b0	2026-09-05 13:29:09.702	2026-09-05 13:29:09.703	2026-09-05 13:29:09.703
c19baae468fe14774e81c080a	org_eis_01	JE-2026-0044	2026-09-05 13:30:56.97	Payment received (receipt EIS/RCT/2026/0038)	pay:cee62fc556ec9ce4bdddaa44b	POSTED	228000.00	c49534bf360c86136c6c382b0	2026-09-05 13:30:57.108	2026-09-05 13:30:57.109	2026-09-05 13:30:57.109
cd90fde9a85d3e13d5f050694	org_eis_01	JE-2026-0045	2026-09-05 13:32:05.936	Payment received (receipt EIS/RCT/2026/0039)	pay:cc80aace3e1aff202d21449e5	POSTED	15000.00	c49534bf360c86136c6c382b0	2026-09-05 13:32:06.068	2026-09-05 13:32:06.069	2026-09-05 13:32:06.069
cb294056f5094e2420fca1ffd	org_eis_01	JE-2026-0046	2026-09-05 13:33:40.59	Payment received (receipt EIS/RCT/2026/0040)	pay:c287acc1ce35335e500da3557	POSTED	31500.00	c49534bf360c86136c6c382b0	2026-09-05 13:33:40.717	2026-09-05 13:33:40.718	2026-09-05 13:33:40.718
cb9ea359e70bb0a92497b18ed	org_eis_01	JE-2026-0047	2026-09-05 13:35:50.028	Payment received (receipt EIS/RCT/2026/0041)	pay:cf0d109e007a99edc9ca56dff	POSTED	55000.00	c49534bf360c86136c6c382b0	2026-09-05 13:35:50.154	2026-09-05 13:35:50.155	2026-09-05 13:35:50.155
cc2f8d16c780703b710d8861f	org_eis_01	JE-2026-0048	2026-09-05 13:37:53.894	Payment received (receipt EIS/RCT/2026/0042)	pay:ca67dd3e72116170798c652d2	POSTED	60000.00	c49534bf360c86136c6c382b0	2026-09-05 13:37:54.018	2026-09-05 13:37:54.019	2026-09-05 13:37:54.019
c714951aaa0503b6a64698638	org_eis_01	JE-2026-0049	2026-09-05 13:38:53.336	Payment received (receipt EIS/RCT/2026/0043)	pay:c99aa432e11ca9c80f8f8ae5e	POSTED	58000.00	c49534bf360c86136c6c382b0	2026-09-05 13:38:53.465	2026-09-05 13:38:53.466	2026-09-05 13:38:53.466
c205fd48860f9f4f916fc0755	org_eis_01	JE-2026-0050	2026-09-05 13:40:30.861	Payment received (receipt EIS/RCT/2026/0044)	pay:cfa0178ade4bf5e9233366734	POSTED	12000.00	c49534bf360c86136c6c382b0	2026-09-05 13:40:30.997	2026-09-05 13:40:30.998	2026-09-05 13:40:30.998
c873d5153625ee3d6e2880f5e	org_eis_01	JE-2026-0051	2026-09-07 09:00:15.529	Payment received (receipt EIS/RCT/2026/0045)	pay:c266dace7a27e9eedcfa98c44	POSTED	35000.00	c49534bf360c86136c6c382b0	2026-09-07 09:00:15.684	2026-09-07 09:00:15.685	2026-09-07 09:00:15.685
c89843cf5f7a404f2ad7d9d2d	org_eis_01	JE-2026-0052	2026-09-07 09:01:08.661	Payment received (receipt EIS/RCT/2026/0046)	pay:cc146e80ec2eed45733b65674	POSTED	27000.00	c49534bf360c86136c6c382b0	2026-09-07 09:01:08.788	2026-09-07 09:01:08.789	2026-09-07 09:01:08.789
cd853bd6c31a9412432563cdb	org_eis_01	JE-2026-0053	2026-09-07 12:16:57.199	Payment received (receipt EIS/RCT/2026/0047)	pay:c7e3d68ca6c4069d3562bb345	POSTED	225000.00	c2fc583a2caf72b9c98439bf1	2026-09-07 12:16:57.332	2026-09-07 12:16:57.333	2026-09-07 12:16:57.333
c3e47b58d2a1aeae33296efcf	org_eis_01	JE-2026-0054	2026-09-07 12:17:39.872	Journal entry	techpay:ca5395e887360fe795856fead	POSTED	125000.00	c2fc583a2caf72b9c98439bf1	2026-09-07 12:17:40.003	2026-09-07 12:17:40.004	2026-09-07 12:17:40.004
c387166d1e59b2af3f302f815	org_eis_01	JE-2026-0055	2026-09-07 12:21:36.771	Payment received (receipt EIS/RCT/2026/0048)	pay:c2da57a97aca5d5b809be341a	POSTED	174000.00	c2fc583a2caf72b9c98439bf1	2026-09-07 12:21:36.9	2026-09-07 12:21:36.901	2026-09-07 12:21:36.901
ca9b52c42e9d70faabff41fcd	org_eis_01	JE-2026-0056	2026-09-07 12:22:10.753	Journal entry	techpay:c32743cf0f93cfc9245fc3a79	POSTED	43500.00	c2fc583a2caf72b9c98439bf1	2026-09-07 12:22:10.875	2026-09-07 12:22:10.876	2026-09-07 12:22:10.876
c4fcaac43a1feef0bc6471c92	org_eis_01	JE-2026-0057	2026-09-07 13:49:44.883	Journal entry	techpay:c2a860ad1c8cedb5bb6c97edf	POSTED	172500.00	c2fc583a2caf72b9c98439bf1	2026-09-07 13:49:45.01	2026-09-07 13:49:45.011	2026-09-07 13:49:45.011
c530b8d7f416a07d9005e240c	org_eis_01	JE-2026-0058	2026-09-08 10:17:41.381	Payment received (receipt EIS/RCT/2026/0049)	pay:cb0d4c891d46314236269952a	POSTED	3040000.00	c2fc583a2caf72b9c98439bf1	2026-09-08 10:17:41.519	2026-09-08 10:17:41.52	2026-09-08 10:17:41.52
c55db74fc220a4a28390	org_eis_01	JE-BF-0025	2026-06-05 00:00:00	Expense EXP-2026-0001 — Delivery fees (backfill)	expense:ca91850a95251736feda8f105	POSTED	250000.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:04.515	2026-08-26 13:23:04.515	2026-08-26 13:23:04.515
c08a19210f37166a4980	org_eis_01	JE-BF-0028	2026-06-04 00:00:00	Expense EXP-2026-0004 — Shop rent (backfill)	expense:cf8f31a6bc17b23e034008180	POSTED	35000.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:09.949	2026-08-26 13:23:09.949	2026-08-26 13:23:09.949
c3235b2b3e4c7c333f4f	org_eis_01	JE-BF-0029	2026-06-04 00:00:00	Expense EXP-2026-0005 — Internet bundle (backfill)	expense:cbbf1f910e020f96738e70b38	POSTED	32000.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:11.279	2026-08-26 13:23:11.279	2026-08-26 13:23:11.279
cfb7468b182aa19a40ef	org_eis_01	JE-BF-0033	2026-06-02 00:00:00	Expense EXP-2026-0009 — Generator fuel (backfill)	expense:c468caa9587a6a625d658bd19	POSTED	25000.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:17.703	2026-08-26 13:23:17.703	2026-08-26 13:23:17.703
c857f1bd4b9fce3ffc0f	org_eis_01	JE-BF-0036	2026-06-09 00:00:00	Expense EXP-2026-0012 — Staff lunch (backfill)	expense:c02f61c58d3e90998aa187740	POSTED	22500.00	c5204bfc916eb95e5896b0501	2026-08-26 13:23:23.056	2026-08-26 13:23:23.056	2026-08-26 13:23:23.056
\.


--
-- Data for Name: JournalLine; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."JournalLine" (id, "journalEntryId", "accountId", debit, credit, description) FROM stdin;
c56c75b1474878c3bd45b71fb	cded2de56b61e3e42d06ebcfd	ced79dcfe28ba911cb16f7a3a	435000.00	0.00	Cash received
ce9e053d218de5fca1b0a211a	cded2de56b61e3e42d06ebcfd	cc2c896434b96498fd6aa89ba	0.00	435000.00	Sales revenue
c6a98e2418f831fe994c0c238	c802c2b6799166391567378c9	ced79dcfe28ba911cb16f7a3a	225000.00	0.00	Cash received
c7812315c519a1cf77467b833	c802c2b6799166391567378c9	cc2c896434b96498fd6aa89ba	0.00	225000.00	Sales revenue
c1d4cec3ceb2f281ce900b4a9	c46f2b23e137cb9bb3de8fb05	ced79dcfe28ba911cb16f7a3a	2382.00	0.00	Cash received
c6f7e5ff2bdf0740250a92122	c46f2b23e137cb9bb3de8fb05	cc2c896434b96498fd6aa89ba	0.00	2382.00	Sales revenue
cfe8ca0a0f9881dd16f5319a7	cbb1511d9a75f1a9d67bb9729	ced79dcfe28ba911cb16f7a3a	270000.00	0.00	Cash received
c8c42fc4bf0de6b535b22305f	cbb1511d9a75f1a9d67bb9729	cc2c896434b96498fd6aa89ba	0.00	270000.00	Sales revenue
c28aace5294e87c317c44d8fc	c3c4cf854f2debd6cecc328b5	ced79dcfe28ba911cb16f7a3a	638000.00	0.00	Cash received
cc65f058ec1a5a284336266b0	c3c4cf854f2debd6cecc328b5	cc2c896434b96498fd6aa89ba	0.00	638000.00	Sales revenue
ca3a6f8cadfcaa68d71ef03bf	cdee5b434c0062d6eae1208e7	ced79dcfe28ba911cb16f7a3a	4068000.00	0.00	Cash received
c7f5956003fd6dc4e5e6dc1ae	cdee5b434c0062d6eae1208e7	cc2c896434b96498fd6aa89ba	0.00	4068000.00	Sales revenue
c3b75d857008ded0e02dd3819	c3fbe66343cf3e8ba7f927828	ced79dcfe28ba911cb16f7a3a	69000.00	0.00	Cash received
c679dd08fc8b8b2a372b59e54	c3fbe66343cf3e8ba7f927828	cc2c896434b96498fd6aa89ba	0.00	69000.00	Sales revenue
c0eb7b107482890f62185df53	ca4de0844d35f0197deed967a	ced79dcfe28ba911cb16f7a3a	124000.00	0.00	Cash received
ce26d9b55a7ba4c9da80d1f25	ca4de0844d35f0197deed967a	cc2c896434b96498fd6aa89ba	0.00	124000.00	Sales revenue
c5a8ffe55d1ce0e82f65a4f25	cde5d2fd6cf5548df5aeaf3c0	ced79dcfe28ba911cb16f7a3a	110000.00	0.00	Cash received
c05dec9277155257c76f326a3	cde5d2fd6cf5548df5aeaf3c0	cc2c896434b96498fd6aa89ba	0.00	110000.00	Sales revenue
c315e9bb02c4d91ad91c67a88	c4825fa60bd1b05d6a07533db	ced79dcfe28ba911cb16f7a3a	499500.00	0.00	Cash received
c5c0acdef2a9fcd4c8dbeaf4f	c4825fa60bd1b05d6a07533db	cc2c896434b96498fd6aa89ba	0.00	499500.00	Sales revenue
c41eb7a6ce793955d2ab1974b	caf931c3a87c56a0ea440ce74	ced79dcfe28ba911cb16f7a3a	2811.00	0.00	Cash received
cd286f5ce1224c72b4e936aec	caf931c3a87c56a0ea440ce74	cc2c896434b96498fd6aa89ba	0.00	2811.00	Sales revenue
cebc88da8a5c80c093443345b	c53d789dc2098cb28e01b80d6	ced79dcfe28ba911cb16f7a3a	11500.00	0.00	Cash received
c939c51ea6a25542c21dac557	c53d789dc2098cb28e01b80d6	cc2c896434b96498fd6aa89ba	0.00	11500.00	Sales revenue
c109127da0e6b37cbbaf3651c	ca773cef374b034e1c364e881	ced79dcfe28ba911cb16f7a3a	899750.00	0.00	Cash received
ccc8f103bee4e30643c535a94	ca773cef374b034e1c364e881	cc2c896434b96498fd6aa89ba	0.00	899750.00	Sales revenue
c872ada49d45841a0ac78d880	cd7508e9a340b17a4925c060c	ced79dcfe28ba911cb16f7a3a	39600000.00	0.00	Cash received
c8d5d55365f39f77119ed67dc	cd7508e9a340b17a4925c060c	cc2c896434b96498fd6aa89ba	0.00	39600000.00	Sales revenue
c3f8f01126915e4f33a3450db	ce986a741696a8acf3c106531	ced79dcfe28ba911cb16f7a3a	136000.00	0.00	Cash received
cd2c4ae2f584b9f847e8d6701	ce986a741696a8acf3c106531	cc2c896434b96498fd6aa89ba	0.00	136000.00	Sales revenue
cbd75274eec89bf81fbe1ee57	c10471f42cbdea9baadd97bd9	ced79dcfe28ba911cb16f7a3a	40000.00	0.00	Cash received
c2f76a277b5733bb7c03bcd58	c10471f42cbdea9baadd97bd9	cc2c896434b96498fd6aa89ba	0.00	40000.00	Sales revenue
c9161bc0126ce0378df5d3fcd	ca53139b93823dc413d273682	ced79dcfe28ba911cb16f7a3a	13000.00	0.00	Cash received
cbf42ac638066fcf810ff6e34	ca53139b93823dc413d273682	cc2c896434b96498fd6aa89ba	0.00	13000.00	Sales revenue
c0fea5fb847b1c9235f4b1bfe	c6b9d9a1e2addc5048dd57dc9	ced79dcfe28ba911cb16f7a3a	12000.00	0.00	Cash received
cb8754cdbabc79a1eb14708da	c6b9d9a1e2addc5048dd57dc9	cc2c896434b96498fd6aa89ba	0.00	12000.00	Sales revenue
c4f195cf46f485e8857f1358a	c6a16f6857c3193acf5b3771d	ced79dcfe28ba911cb16f7a3a	160000.00	0.00	Cash received
cbb835682ea3c3a0ad81d6608	c6a16f6857c3193acf5b3771d	cc2c896434b96498fd6aa89ba	0.00	160000.00	Sales revenue
c8eefe897669abb5eea0e728d	cb9eb72fabe728a34fe1eaf32	ced79dcfe28ba911cb16f7a3a	62000.00	0.00	Cash received
c03111cc4bc2ac53be6ea4760	cb9eb72fabe728a34fe1eaf32	cc2c896434b96498fd6aa89ba	0.00	62000.00	Sales revenue
c9879fd88c3a40a35cd838753	c17673db17eb9b0790b7d1f0b	ced79dcfe28ba911cb16f7a3a	155000.00	0.00	Cash received
ca7099bc957a06043a4b8e2d6	c17673db17eb9b0790b7d1f0b	cc2c896434b96498fd6aa89ba	0.00	155000.00	Sales revenue
cea02a52b37bbd5bebdcaa0be	cd3a12c03af9f8ac9d02697f9	ced79dcfe28ba911cb16f7a3a	165000.00	0.00	Cash received
cc08c70a14272e87ec3269b66	cd3a12c03af9f8ac9d02697f9	cc2c896434b96498fd6aa89ba	0.00	165000.00	Sales revenue
c2c467c1cc962b0012d753f34	c205182b6ea96d32feb64ca40	c8c0e459c2f62b136ff799f18	110000.00	0.00	Technician labour
cc2aac9e365564f6b2b74493d	c205182b6ea96d32feb64ca40	ced79dcfe28ba911cb16f7a3a	0.00	110000.00	Cash paid to technician
ca67b15a06e4bcb43841ce3d8	cae335e0f0008acf4e777ba03	c8c0e459c2f62b136ff799f18	406000.00	0.00	Technician labour
c2bb9f15c613010871ce7f57e	cae335e0f0008acf4e777ba03	ced79dcfe28ba911cb16f7a3a	0.00	406000.00	Cash paid to technician
cd5c4221df6f190847a0	c55db74fc220a4a28390	c8c0e459c2f62b136ff799f18	250000.00	0.00	Operating expense
cac02146f32d869df007	c55db74fc220a4a28390	ced79dcfe28ba911cb16f7a3a	0.00	250000.00	Cash paid
ce3b501b57b855a56428	ca7fe04b974c2c0be8e1	c8c0e459c2f62b136ff799f18	1402500.00	0.00	Operating expense
c13edf286f1f8a312293	ca7fe04b974c2c0be8e1	ced79dcfe28ba911cb16f7a3a	0.00	1402500.00	Cash paid
c41011d220ee511bf758	c1215b1b13f01d7d555c	c8c0e459c2f62b136ff799f18	875000.00	0.00	Operating expense
ca888ee13dffb6b64a70	c1215b1b13f01d7d555c	ced79dcfe28ba911cb16f7a3a	0.00	875000.00	Cash paid
ce81e48e7b757fc043ec	c08a19210f37166a4980	c8c0e459c2f62b136ff799f18	35000.00	0.00	Operating expense
c403b6d44ec58b5c0639	c08a19210f37166a4980	ced79dcfe28ba911cb16f7a3a	0.00	35000.00	Cash paid
cf9c0b5c413256589413	c3235b2b3e4c7c333f4f	c8c0e459c2f62b136ff799f18	32000.00	0.00	Operating expense
c42ad04f629ea4b49118	c3235b2b3e4c7c333f4f	ced79dcfe28ba911cb16f7a3a	0.00	32000.00	Cash paid
cab85d4fe72b78219741	c3ab5083c198f1e6d34c	c8c0e459c2f62b136ff799f18	56000.00	0.00	Operating expense
c3a793af8fdb31c4cf62	c3ab5083c198f1e6d34c	ced79dcfe28ba911cb16f7a3a	0.00	56000.00	Cash paid
c278dca6f32818057784	c6d38cfe75ccb4f6cbb0	c8c0e459c2f62b136ff799f18	22750.00	0.00	Operating expense
c1281782738f93533df1	c6d38cfe75ccb4f6cbb0	ced79dcfe28ba911cb16f7a3a	0.00	22750.00	Cash paid
c4944d67a6eff88b0e2c	cf50f85b9fa599a72bd6	c8c0e459c2f62b136ff799f18	93000.00	0.00	Operating expense
ce7479eeea02cb1af4f9	cf50f85b9fa599a72bd6	ced79dcfe28ba911cb16f7a3a	0.00	93000.00	Cash paid
c827f5a293c636d8f358	cfb7468b182aa19a40ef	c8c0e459c2f62b136ff799f18	25000.00	0.00	Operating expense
cc37f52789b561974028	cfb7468b182aa19a40ef	ced79dcfe28ba911cb16f7a3a	0.00	25000.00	Cash paid
cbeb5f6cecc5310629a7	c414e30ebe0f9f602c63	c8c0e459c2f62b136ff799f18	34000.00	0.00	Operating expense
cab890d48f1970e55ba4	c414e30ebe0f9f602c63	ced79dcfe28ba911cb16f7a3a	0.00	34000.00	Cash paid
cd37c724b589a977484e	cf4c1c59cce12a1d94ac	c8c0e459c2f62b136ff799f18	55000.00	0.00	Operating expense
c368e571877c125db011	cf4c1c59cce12a1d94ac	ced79dcfe28ba911cb16f7a3a	0.00	55000.00	Cash paid
c498d872a812ddd9a93d	c857f1bd4b9fce3ffc0f	c8c0e459c2f62b136ff799f18	22500.00	0.00	Operating expense
c585b8b2cabd26804de8	c857f1bd4b9fce3ffc0f	ced79dcfe28ba911cb16f7a3a	0.00	22500.00	Cash paid
c41658da5e31db6a8c69	c4a87057987a4b27061f	c8c0e459c2f62b136ff799f18	82500.00	0.00	Operating expense
cf129e212375ac7ffa7a	c4a87057987a4b27061f	ced79dcfe28ba911cb16f7a3a	0.00	82500.00	Cash paid
c9d96a1ddda335e3e82b	c270879fabb16e2af7fe	c8c0e459c2f62b136ff799f18	407650.00	0.00	Operating expense
ca49022eb6493d35a0c6	c270879fabb16e2af7fe	ced79dcfe28ba911cb16f7a3a	0.00	407650.00	Cash paid
cee9250758f82e755bdf3f4cc	cbd52bcde0ee190e0468a7201	ced79dcfe28ba911cb16f7a3a	945500.00	0.00	Cash received
c87efd50d92184ded65e7724b	cbd52bcde0ee190e0468a7201	cc2c896434b96498fd6aa89ba	0.00	945500.00	Sales revenue
c75bc9008b6c27bc8864cfa9d	ce01be9538dbcfa70bf1bb5d6	c8c0e459c2f62b136ff799f18	356500.00	0.00	Technician labour
ce7ec657c879cd4601d6a9398	ce01be9538dbcfa70bf1bb5d6	ced79dcfe28ba911cb16f7a3a	0.00	356500.00	Cash paid to technician
cfb716934735b6907892c341d	ca69b5b4c65e9b01dc822332c	ced79dcfe28ba911cb16f7a3a	320000.00	0.00	Cash received
c0de02ac3c03e80df05ca1e00	ca69b5b4c65e9b01dc822332c	cc2c896434b96498fd6aa89ba	0.00	320000.00	Sales revenue
cfe4066e32870d1f3ee6200ea	ce62de81872e85a21778f0b83	ced79dcfe28ba911cb16f7a3a	450000.00	0.00	Cash received
c0db94cced498aa376e3238b9	ce62de81872e85a21778f0b83	cc2c896434b96498fd6aa89ba	0.00	450000.00	Sales revenue
c02dc3395e98adcada0076449	c136eccf8e1a8bf98da0f7a9d	ced79dcfe28ba911cb16f7a3a	82500.00	0.00	Cash received
c2cf1ffdc82bbd62ce9540da5	c136eccf8e1a8bf98da0f7a9d	cc2c896434b96498fd6aa89ba	0.00	82500.00	Sales revenue
cf8b3c67798e677555adec9ce	c1ec59f01d27eadfcb5eaf62a	ced79dcfe28ba911cb16f7a3a	2196000.00	0.00	Cash received
cf00fe9e289ea4b2b55289feb	c1ec59f01d27eadfcb5eaf62a	cc2c896434b96498fd6aa89ba	0.00	2196000.00	Sales revenue
c6c3b21c651d449b2e8489918	cfe0b6411965f386d407ca8f6	ced79dcfe28ba911cb16f7a3a	617500.00	0.00	Cash received
cf17b62d27f1d8662b48910ab	cfe0b6411965f386d407ca8f6	cc2c896434b96498fd6aa89ba	0.00	617500.00	Sales revenue
cf87ff680263caaa822f8c1e2	cd88f6f3900be9ac07d4b2973	ced79dcfe28ba911cb16f7a3a	292500.00	0.00	Cash received
c4a0639469f86fac0c6790615	cd88f6f3900be9ac07d4b2973	cc2c896434b96498fd6aa89ba	0.00	292500.00	Sales revenue
cacd77a124afba4788631d641	c5571eabb3ee39efc689afca2	cc2c896434b96498fd6aa89ba	652500.00	0.00	Refund of sales revenue
c85a2d695c3ff8bf18fa6fd1c	c5571eabb3ee39efc689afca2	ced79dcfe28ba911cb16f7a3a	0.00	652500.00	Cash refunded
c1f107a7f0db32990f1e02f8c	c0925e670bbec6e8fb5f200d0	ced79dcfe28ba911cb16f7a3a	0.00	292500.00	Cash received
ce9ecaabadc98845de661aa95	c0925e670bbec6e8fb5f200d0	cc2c896434b96498fd6aa89ba	292500.00	0.00	Sales revenue
c0124f6a34640319f75f8ee04	c40f9b4f59c0ae8ba3a63441f	cc2c896434b96498fd6aa89ba	0.00	652500.00	Refund of sales revenue
c30abb5b314fc3ab40300996f	c40f9b4f59c0ae8ba3a63441f	ced79dcfe28ba911cb16f7a3a	652500.00	0.00	Cash refunded
c595fc77762920cef4e738392	cd1d95e590c1fdf20d06a74c8	ced79dcfe28ba911cb16f7a3a	0.00	617500.00	Cash received
c36263f0fdf52b1c1ada1d24c	cd1d95e590c1fdf20d06a74c8	cc2c896434b96498fd6aa89ba	617500.00	0.00	Sales revenue
c7d6700df200e26e655e792cd	ca67aa94ddc797a9070c63d62	ced79dcfe28ba911cb16f7a3a	517500.00	0.00	Cash received
c2986b58592294eac203d24a9	ca67aa94ddc797a9070c63d62	cc2c896434b96498fd6aa89ba	0.00	517500.00	Sales revenue
cc00336b5dca07186bbef03cb	cdf3db87759ff2927ad2de6ff	ced79dcfe28ba911cb16f7a3a	155000.00	0.00	Cash received
cf1de3fdd669ba98c527d424e	cdf3db87759ff2927ad2de6ff	cc2c896434b96498fd6aa89ba	0.00	155000.00	Sales revenue
cdbce480ece56f121940d5975	c7cacb0fc47624739a8eb0802	ced79dcfe28ba911cb16f7a3a	60000.00	0.00	Cash received
c88d87c5277c08d40ee443189	c7cacb0fc47624739a8eb0802	cc2c896434b96498fd6aa89ba	0.00	60000.00	Sales revenue
c4781879991453589622ff2b8	c5e366b3fb8c38bf661496c84	ced79dcfe28ba911cb16f7a3a	43500.00	0.00	Cash received
cb3726a23b6882866df24e292	c5e366b3fb8c38bf661496c84	cc2c896434b96498fd6aa89ba	0.00	43500.00	Sales revenue
cf4df3bf43138e2f49f8e6885	c91763b7963424f421b7c8f07	ced79dcfe28ba911cb16f7a3a	160000.00	0.00	Cash received
c835071dd3ce7e26726568e39	c91763b7963424f421b7c8f07	cc2c896434b96498fd6aa89ba	0.00	160000.00	Sales revenue
ca3626b70c797ebabf67f00df	cfc75eab416f3d765cb7f907e	ced79dcfe28ba911cb16f7a3a	216000.00	0.00	Cash received
c45ac4c7e2176b4c34402a584	cfc75eab416f3d765cb7f907e	cc2c896434b96498fd6aa89ba	0.00	216000.00	Sales revenue
c8ee4235347556085392c7d9a	c681494a84cb27221fc7ba4ed	ced79dcfe28ba911cb16f7a3a	99000.00	0.00	Cash received
cc8db2b55ed2bf6bc8e80231e	c681494a84cb27221fc7ba4ed	cc2c896434b96498fd6aa89ba	0.00	99000.00	Sales revenue
c232f4f84ee5d0a645481fbd6	c19baae468fe14774e81c080a	ced79dcfe28ba911cb16f7a3a	228000.00	0.00	Cash received
c53cd99c7a14d668a6af73f60	c19baae468fe14774e81c080a	cc2c896434b96498fd6aa89ba	0.00	228000.00	Sales revenue
c8dcb270c601c34244fc94292	cd90fde9a85d3e13d5f050694	ced79dcfe28ba911cb16f7a3a	15000.00	0.00	Cash received
c83b69df295600213616c9660	cd90fde9a85d3e13d5f050694	cc2c896434b96498fd6aa89ba	0.00	15000.00	Sales revenue
cd1740c592aff88288e9a0587	cb294056f5094e2420fca1ffd	ced79dcfe28ba911cb16f7a3a	31500.00	0.00	Cash received
cc2d291abdd247088bbad2309	cb294056f5094e2420fca1ffd	cc2c896434b96498fd6aa89ba	0.00	31500.00	Sales revenue
c5a579e9f9b95dfc75ab1decc	cb9ea359e70bb0a92497b18ed	ced79dcfe28ba911cb16f7a3a	55000.00	0.00	Cash received
c155ac64ae291653d83086268	cb9ea359e70bb0a92497b18ed	cc2c896434b96498fd6aa89ba	0.00	55000.00	Sales revenue
c5ba360f238d1b8b4ab3d9354	cc2f8d16c780703b710d8861f	ced79dcfe28ba911cb16f7a3a	60000.00	0.00	Cash received
c831b7487e27893bce37c14ea	cc2f8d16c780703b710d8861f	cc2c896434b96498fd6aa89ba	0.00	60000.00	Sales revenue
ce00d756fa31c25f2c8b3f55e	c714951aaa0503b6a64698638	ced79dcfe28ba911cb16f7a3a	58000.00	0.00	Cash received
c322cdffae0eb265cede83338	c714951aaa0503b6a64698638	cc2c896434b96498fd6aa89ba	0.00	58000.00	Sales revenue
c2180dd3907d1e6355b454bce	c205fd48860f9f4f916fc0755	ced79dcfe28ba911cb16f7a3a	12000.00	0.00	Cash received
c5c64db43987e23f9a0f4c581	c205fd48860f9f4f916fc0755	cc2c896434b96498fd6aa89ba	0.00	12000.00	Sales revenue
c3133e695a9a2bb7f17d915ac	c873d5153625ee3d6e2880f5e	ced79dcfe28ba911cb16f7a3a	35000.00	0.00	Cash received
c978d0ea23434bafbef101b2b	c873d5153625ee3d6e2880f5e	cc2c896434b96498fd6aa89ba	0.00	35000.00	Sales revenue
cde6e6bac138f043b57459107	c89843cf5f7a404f2ad7d9d2d	ced79dcfe28ba911cb16f7a3a	27000.00	0.00	Cash received
c589984b0d27d15f54ab0a497	c89843cf5f7a404f2ad7d9d2d	cc2c896434b96498fd6aa89ba	0.00	27000.00	Sales revenue
ce5c4d6d8bab4a0bac60ed6e2	cd853bd6c31a9412432563cdb	ced79dcfe28ba911cb16f7a3a	225000.00	0.00	Cash received
cd4d6ea38ce5f3f9c6046a53e	cd853bd6c31a9412432563cdb	cc2c896434b96498fd6aa89ba	0.00	225000.00	Sales revenue
cfb31fb02762e91ec5811e43d	c3e47b58d2a1aeae33296efcf	c8c0e459c2f62b136ff799f18	125000.00	0.00	Technician labour
cf9b1cdde1e8e74ebef1a4b94	c3e47b58d2a1aeae33296efcf	ced79dcfe28ba911cb16f7a3a	0.00	125000.00	Cash paid to technician
c09d6b845d7e52702c77a9546	c387166d1e59b2af3f302f815	ced79dcfe28ba911cb16f7a3a	174000.00	0.00	Cash received
c24de56ebd5d948f8709ee466	c387166d1e59b2af3f302f815	cc2c896434b96498fd6aa89ba	0.00	174000.00	Sales revenue
cebc1ff31d50f8a8255617dea	ca9b52c42e9d70faabff41fcd	c8c0e459c2f62b136ff799f18	43500.00	0.00	Technician labour
c04e27301d6f3d1836188ca7e	ca9b52c42e9d70faabff41fcd	ced79dcfe28ba911cb16f7a3a	0.00	43500.00	Cash paid to technician
c6abeb630a31c6d544ee5b048	c4fcaac43a1feef0bc6471c92	c8c0e459c2f62b136ff799f18	172500.00	0.00	Technician labour
cbc2e564b3be93fae2b21452b	c4fcaac43a1feef0bc6471c92	ced79dcfe28ba911cb16f7a3a	0.00	172500.00	Cash paid to technician
c9de12096acf834a4a48784d5	c530b8d7f416a07d9005e240c	ced79dcfe28ba911cb16f7a3a	3040000.00	0.00	Cash received
cc6a39df58abe913c359519e4	c530b8d7f416a07d9005e240c	cc2c896434b96498fd6aa89ba	0.00	3040000.00	Sales revenue
\.


--
-- Data for Name: Lead; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Lead" (id, "orgId", "branchId", "fullName", phone, email, organization, interest, source, status, "estimatedValue", score, notes, "lostReason", "clientId", "assignedToId", "createdById", "convertedAt", "closedAt", "followUpAt", "createdAt", "updatedAt") FROM stdin;
cdb83c5091b8db6f65b75d0af	org_eis_01	\N	Lead E5C87A	+256700000098	lead-1@example.test	Example HEALTH CENTRE 1	Server storage	PHONE	WON	3850000.00	0	Needs two laptops	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-06-10 13:43:24.928	\N	\N	2026-06-05 14:36:22.551	2026-06-10 13:43:24.929
c1899d5f1664e31c79a220978	org_eis_01	\N	Lead 84B633	+256700000099	lead-2@example.test	Example gas 2	\N	WALK_IN	NEW	\N	0	Needs two laptops	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-25 14:36:13.668	2026-08-25 14:36:13.668
c5f1b996e3d2cbd5410aa4796	org_eis_01	\N	Lead 3013F3	+256700000100	\N	\N	\N	WALK_IN	NEW	\N	0	Has a service provider, call again next month	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-26 09:45:30.41	2026-08-26 09:45:30.41
cbbaeb6510a1386ccd6d321af	org_eis_01	\N	Lead 9FA07C	+256700000101	\N	\N	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-27 12:59:38.608	2026-08-27 12:59:38.608
ce14a7e40bab5875f2d84a8e7	org_eis_01	\N	Lead BD711B	+256700000102	\N	\N	\N	WALK_IN	NEW	\N	0	Asked for a price list by email	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-27 13:11:16.996	2026-08-27 13:11:16.996
c782493d5e190435b9d0ca395	org_eis_01	\N	Lead C13C1B	+256700000103	lead-6@example.test	Example school 6	\N	WALK_IN	NEW	\N	0	Asked for a price list by email	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 11:50:58.896	2026-08-31 11:50:58.896
c966398578fff47b5224d7497	org_eis_01	\N	Lead 5CD78F	+256700000104	lead-7@example.test	Example HEALTH CENTRE 7	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 11:52:16.854	2026-08-31 11:52:16.854
ce861e27b4e5d02d2ffa6de95	org_eis_01	\N	Lead FA5DE9	+256700000105	lead-8@example.test	Example gas 8	\N	WALK_IN	NEW	\N	0	Has a service provider, call again next month	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 11:59:56.904	2026-08-31 11:59:56.904
c50135f8b998d290bdfc5e770	org_eis_01	\N	Lead 91CD79	+256700000106	lead-9@example.test	Example International 9	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 12:01:17.458	2026-08-31 12:01:17.458
c5aecb4dc8d2a902ff836aa66	org_eis_01	\N	Lead 7473E7	+256700000107	\N	\N	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 12:02:07.622	2026-08-31 12:02:07.622
cb757b89777f4f6d9b3cc0773	org_eis_01	\N	Lead 36F482	+256700000108	lead-11@example.test	\N	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 12:02:53.23	2026-08-31 12:02:53.23
c8599c22c4b34de6c2f7e9d6a	org_eis_01	\N	Lead 72E4AC	+256700000109	lead-12@example.test	\N	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 12:11:21.332	2026-08-31 12:11:21.332
ce5f475e40f08346546043cde	org_eis_01	\N	Lead 64E757	+256700000110	lead-13@example.test	Example International 13	Printer	WALK_IN	NEW	\N	0	Needs two laptops	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-09-02 07:48:34.481	2026-09-02 07:48:34.481
c1da6e40a28267f7ac2f8986a	org_eis_01	\N	Lead B2C91E	+256700000111	\N	\N	Laptops for the office	SOCIAL_MEDIA	CONTACTED	475000.00	0	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	\N	\N	\N	2026-06-01 13:40:21.257	2026-06-01 13:56:59.703
cec4352b2ec1e435ce998f6b7	org_eis_01	\N	Lead E7B12C	+256700000112	\N	Example school 15	Computer maintenance	PHONE	NEW	\N	0	Asked for a price list by email	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-06-02 05:54:26.791	2026-06-02 05:54:26.791
cde19a2d5a64d37d75b982acb	org_eis_01	\N	Lead 484C7C	+256700000113	\N	Example HEALTH CENTRE 16	Server storage	PHONE	LOST	\N	0	Needs two laptops	Other	\N	\N	c8e448e0c73bdbce927b2145d	\N	2026-06-05 16:31:03.969	\N	2026-06-02 05:56:26.417	2026-06-05 16:31:03.97
cba52044ffa1af1a7c67f9cb7	org_eis_01	\N	Lead E5C71B	+256700000114	\N	Example school 17	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 12:10:24.428	2026-08-31 12:10:24.428
c9461fa88d629f240668d3be6	org_eis_01	\N	Lead D983F1	+256700000115	\N	Example Group Ltd 18	low price laptop	PHONE	LOST	\N	0	Asked for a price list by email	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	2026-08-30 18:48:06.869	\N	2026-06-02 05:54:29.992	2026-08-30 18:48:06.87
c2ffb3d7d5ac0a4c3efd8edfa	org_eis_01	\N	Lead DB579C	+256700000116	\N	Example gas 19	Computer maintenance	PHONE	NEW	\N	0	Asked for a price list by email	\N	\N	\N	c2fc583a2caf72b9c98439bf1	\N	\N	\N	2026-06-05 14:38:34.524	2026-06-05 14:38:34.524
c586d62eaf6dfeedda5f3c383	org_eis_01	\N	Lead F9EFCE	+256700000117	\N	Example International 20	low price laptop	WALK_IN	QUALIFIED	33750000.00	0	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	\N	\N	\N	2026-06-05 16:19:19.443	2026-06-25 14:08:01.607
c0ca047f3b85ae8a12970469d	org_eis_01	\N	Lead DA7FB2	+256700000118	\N	\N	Laptops for the office	SOCIAL_MEDIA	LOST	800000.00	0	\N	No budget	\N	\N	c2fc583a2caf72b9c98439bf1	\N	2026-06-10 13:44:14.542	\N	2026-06-05 16:34:44.398	2026-06-10 13:44:14.543
c10550797acb513e9f46e300b	org_eis_01	\N	Lead 17DBBF	+256700000119	\N	\N	Server storage	SOCIAL_MEDIA	LOST	1680000.00	0	\N	Chose competitor	\N	\N	c2fc583a2caf72b9c98439bf1	\N	2026-06-09 15:58:30.826	\N	2026-06-05 16:36:02.956	2026-06-09 15:58:30.827
cc94bc5d027ed166e77bc7d49	org_eis_01	\N	Lead 82BFCC	+256700000120	lead-23@example.test	Example HEALTH CENTRE 23	Server storage	OTHER	NEW	6.00	0	Has a service provider, call again next month	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	2026-07-30 00:00:00	2026-07-30 16:12:38.072	2026-07-30 16:12:38.072
c38aa8432e82be15120155df3	org_eis_01	\N	Lead 63C436	+256700000121	lead-24@example.test	Example International 24	Server storage	OTHER	NEW	8.00	0	Needs two laptops	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	2026-07-30 00:00:00	2026-07-30 16:15:19.834	2026-07-30 16:15:19.834
c70d7cfbe99b0f8e9a66fc219	org_eis_01	\N	Lead 7809BF	+256700000122	\N	\N	\N	WALK_IN	NEW	\N	0	Asked for a price list by email	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-25 14:28:46.833	2026-08-25 14:28:46.833
c0fe5c9f4a90965560c40090a	org_eis_01	\N	Lead BBBC8F	+256700000123	\N	\N	\N	WALK_IN	NEW	\N	0	Has a service provider, call again next month	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-25 14:29:41.955	2026-08-25 14:29:41.955
c7fbe02271e3a9bdc9b11409a	org_eis_01	\N	Lead F36418	+256700000124	\N	\N	\N	WALK_IN	NEW	\N	0	Needs two laptops	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-25 14:31:36.897	2026-08-25 14:31:36.897
cee6977f8c73c8e40cd4b1b9c	org_eis_01	\N	Lead 32061C	+256700000125	\N	Example International 28	\N	WALK_IN	NEW	\N	0	Has a service provider, call again next month	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-06-02 08:20:04.834	2026-06-02 08:20:04.834
cbab26386bf9f0c28c32d13dc	org_eis_01	\N	Lead 915708	+256700000126	\N	Example HEALTH CENTRE 29	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-25 14:27:15.727	2026-08-25 14:27:15.727
c44ae7a33d8b452383d5f6364	org_eis_01	\N	Lead F23297	+256700000127	\N	Example school 30	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-25 14:27:20.056	2026-08-25 14:27:20.056
cecfb1075fbca78c6ac0342c8	org_eis_01	\N	Lead 9725CD	+256700000128	\N	Example gas 31	\N	WALK_IN	CONTACTED	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-25 14:27:23.718	2026-08-30 19:00:48.613
c355a5d1d06c5b3139fc5cfed	org_eis_01	\N	Lead 052C61	+256700000129	lead-32@example.test	Example school 32	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-25 14:34:12.917	2026-08-25 14:34:12.917
cce827b1cdadb7a04d12aec89	org_eis_01	\N	Lead C986EA	+256700000130	lead-33@example.test	Example Group Ltd 33	\N	WALK_IN	NEW	\N	0	Asked for a price list by email	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-26 08:05:07.966	2026-08-26 08:05:07.966
c7a9649db83356b6ad60bff69	org_eis_01	\N	Lead FF699D	+256700000131	\N	\N	\N	WALK_IN	NEW	\N	0	Send options and the client confirms	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-27 10:12:11.425	2026-08-27 10:12:11.425
cd5fedc27cf16833a2787a7ba	org_eis_01	\N	Lead BE04B4	+256700000132	\N	\N	\N	WALK_IN	NEW	\N	0	Has a service provider, call again next month	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-27 13:02:06.372	2026-08-27 13:02:06.372
c6cdc049e68dbabb1272f37ed	org_eis_01	\N	Lead D8BCD0	+256700000133	\N	\N	\N	WALK_IN	NEW	\N	0	Send options and the client confirms	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-27 13:06:23.498	2026-08-27 13:06:23.498
c086fa3a1b75f4a2774ebe206	org_eis_01	\N	Lead 38C17B	+256700000134	\N	\N	\N	WALK_IN	NEW	\N	0	Needs two laptops	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-27 13:07:28.528	2026-08-27 13:07:28.528
cc9bf4ed6a20f991aecce3b5f	org_eis_01	\N	Lead 63533E	+256700000135	\N	\N	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-27 13:12:26.701	2026-08-27 13:12:26.701
ce9e8fae8e744a64ebace6929	org_eis_01	\N	Lead E90BA7	+256700000136	\N	\N	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-27 13:13:15.136	2026-08-27 13:13:15.136
c7ba614dd261455128ed0257e	org_eis_01	\N	Lead 96A9AB	+256700000137	lead-40@example.test	\N	\N	WALK_IN	NEW	\N	0	Laptop	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 11:39:30.206	2026-08-31 11:39:30.206
c64f14f8976ef0368137a9901	org_eis_01	\N	Lead 5012EA	+256700000138	lead-41@example.test	Example Group Ltd 41	\N	WALK_IN	NEW	\N	0	Laptop	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 11:44:54.473	2026-08-31 11:44:54.473
cfb5e093aab0aee44b9f765b7	org_eis_01	\N	Lead F135E0	+256700000139	lead-42@example.test	Example International 42	low price laptop	WALK_IN	NEW	\N	0	Laptop	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 11:54:41.206	2026-08-31 11:54:41.206
ca192d111a15ea67614f50a81	org_eis_01	\N	Lead 69BC45	+256700000140	lead-43@example.test	Example Group Ltd 43	\N	WALK_IN	NEW	\N	0	Asked for a price list by email	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 11:56:28.641	2026-08-31 11:56:28.641
c92016d04a65d134032caba0b	org_eis_01	\N	Lead 3E1853	+256700000141	lead-44@example.test	Example school 44	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 11:58:01.725	2026-08-31 11:58:01.725
c2dbdf4648c8681cb60962fb6	org_eis_01	\N	Lead F349C1	+256700000142	lead-45@example.test	\N	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 12:04:58.178	2026-08-31 12:04:58.178
c8cae7acd81f38531fe3ab7da	org_eis_01	\N	Lead 9C9031	+256700000143	lead-46@example.test	\N	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 12:06:37.298	2026-08-31 12:06:37.298
c5fc6522688ad730a858a8d6c	org_eis_01	\N	Lead BE5841	+256700000144	lead-47@example.test	\N	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 12:07:49.37	2026-08-31 12:07:49.37
c4e1e5f86d1ef52075654a4ce	org_eis_01	\N	Lead FC6227	+256700000145	lead-48@example.test	\N	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 12:09:15.566	2026-08-31 12:09:15.566
c01c93bebaf844525bf5cb970	org_eis_01	\N	Lead BE6F0F	+256700000146	lead-49@example.test	Example HEALTH CENTRE 49	\N	WALK_IN	NEW	\N	0	Laptop	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-09-02 08:57:27.307	2026-09-02 08:57:27.307
ca2691b66da7af0df9b1abd95	org_eis_01	\N	Lead 2FACE1	+256700000147	lead-50@example.test	Example school 50	\N	WALK_IN	NEW	\N	0	Has a service provider, call again next month	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-09-03 16:14:36.211	2026-09-03 16:14:36.211
c88383f024cfdcd16fef1bfe0	org_eis_01	\N	Lead 049258	+256700000148	lead-51@example.test	Example gas 51	\N	WALK_IN	NEW	\N	0	Has a service provider, call again next month	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-31 11:42:16.674	2026-08-31 11:42:16.674
c074090383cc09ff14cfbf39a	org_eis_01	\N	Lead 3DFAE7	+256700000149	lead-52@example.test	Example gas 52	\N	WALK_IN	NEW	\N	0	\N	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-09-02 09:07:14.371	2026-09-02 09:07:14.371
c829b91ae153c8be7ee54a18d	org_eis_01	\N	Lead 2F6992	+256700000150	\N	\N	\N	WALK_IN	NEW	\N	0	Has a service provider, call again next month	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-08-26 07:57:41.387	2026-08-26 07:57:41.387
c95cfbdaddef7cdab64d4b637	org_eis_01	\N	Lead C2FD06	+256700000151	lead-54@example.test	Example gas 54	low price laptop	WALK_IN	NEW	\N	0	Asked for a price list by email	\N	\N	\N	c8e448e0c73bdbce927b2145d	\N	\N	\N	2026-09-02 08:54:51.311	2026-09-02 08:54:51.311
\.


--
-- Data for Name: LeadActivity; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."LeadActivity" (id, "leadId", "userId", type, note, "createdAt") FROM stdin;
c871af13e71aed550f602deff	c1da6e40a28267f7ac2f8986a	c2fc583a2caf72b9c98439bf1	NOTE	Lead created	2026-06-01 13:40:21.37
c927d03b3cacaece4cea46969	c1da6e40a28267f7ac2f8986a	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to CONTACTED	2026-06-01 13:41:33.743
c7441e760da1190b9fcc01132	c1da6e40a28267f7ac2f8986a	c2fc583a2caf72b9c98439bf1	NOTE	Lead details updated	2026-06-01 13:56:59.995
ce2c357e15de068905993e94a	cec4352b2ec1e435ce998f6b7	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-06-02 05:54:26.924
ccb014a650ee0fd62fa44a8fc	c9461fa88d629f240668d3be6	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-06-02 05:54:30.081
c45b94a97e4d8fde352150577	cde19a2d5a64d37d75b982acb	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-06-02 05:56:26.531
c5bd9d6b7e1fb8c8286f87a64	cee6977f8c73c8e40cd4b1b9c	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-06-02 08:20:05.714
c46ab8dc32eb2621ecc6a8de6	cdb83c5091b8db6f65b75d0af	c2fc583a2caf72b9c98439bf1	NOTE	Lead created	2026-06-05 14:36:22.708
c5b8fc2e0c9e56a49fbfebeb1	c2ffb3d7d5ac0a4c3efd8edfa	c2fc583a2caf72b9c98439bf1	NOTE	Lead created	2026-06-05 14:38:34.648
c57bac2188c8a44b2b9c73b23	c586d62eaf6dfeedda5f3c383	c2fc583a2caf72b9c98439bf1	NOTE	Lead created	2026-06-05 16:19:19.595
c45da02ee5b86ae4c1ac29892	c9461fa88d629f240668d3be6	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to LOST	2026-06-05 16:30:39.142
c7dca4a920cbbf96b4c3ea163	c9461fa88d629f240668d3be6	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to LOST	2026-06-05 16:30:43.447
c82876b9ccd42343590d606d0	c9461fa88d629f240668d3be6	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to LOST	2026-06-05 16:30:47.542
c0d0f43f1f9545ca52423deca	c9461fa88d629f240668d3be6	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to LOST	2026-06-05 16:30:51.521
c36e20c0801f067485b4740d4	cde19a2d5a64d37d75b982acb	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to LOST	2026-06-05 16:31:04.153
cfdd0895fc6e5f2ce0c8ad406	c0ca047f3b85ae8a12970469d	c2fc583a2caf72b9c98439bf1	NOTE	Lead created	2026-06-05 16:34:44.524
c440f4d978fb5aa55f4b8eb99	c10550797acb513e9f46e300b	c2fc583a2caf72b9c98439bf1	NOTE	Lead created	2026-06-05 16:36:03.133
c4e5ab380220a689fb6ab32b0	c10550797acb513e9f46e300b	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to CONTACTED	2026-06-05 16:37:15.701
cd89ac8e5da55e8cfff238827	c0ca047f3b85ae8a12970469d	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to CONTACTED	2026-06-05 16:37:22.177
c9a1cfb027a485f755b9bd352	cdb83c5091b8db6f65b75d0af	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to CONTACTED	2026-06-06 12:54:40.137
c43dc02fef62228c036030519	c586d62eaf6dfeedda5f3c383	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to CONTACTED	2026-06-08 15:36:38.4
cd190917ef6a4d9f17afb6b68	cdb83c5091b8db6f65b75d0af	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to QUALIFIED	2026-06-08 15:36:58.159
cdc0d95407fdec46639b9c0b3	c10550797acb513e9f46e300b	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to LOST	2026-06-09 15:58:31.015
c3f30993cb6372058b4db87cd	cdb83c5091b8db6f65b75d0af	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to PROPOSAL_SENT	2026-06-10 13:43:16.95
c131ede47c259884a7fb3231a	cdb83c5091b8db6f65b75d0af	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to WON	2026-06-10 13:43:25.12
c1eeaca7728001997479ce67c	c586d62eaf6dfeedda5f3c383	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to QUALIFIED	2026-06-10 13:43:47.622
c2f4338146633e66e2e99cac5	c0ca047f3b85ae8a12970469d	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to LOST	2026-06-10 13:44:14.704
c0fd397f51098cf33317b2917	c586d62eaf6dfeedda5f3c383	c2fc583a2caf72b9c98439bf1	NOTE	Lead details updated	2026-06-25 14:07:57.928
c279f3d2e6fd56049d2906d01	c586d62eaf6dfeedda5f3c383	c2fc583a2caf72b9c98439bf1	NOTE	Lead details updated	2026-06-25 14:08:01.941
cf6dc1f4989d62df528e93089	cc94bc5d027ed166e77bc7d49	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-07-30 16:12:38.223
c37a8605a1efb55ba3f914264	c38aa8432e82be15120155df3	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-07-30 16:15:19.973
c93ea9830a39a3e2c4e1175b8	cbab26386bf9f0c28c32d13dc	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-25 14:27:15.818
c5f73bdc734e5cf2aee7322d9	c44ae7a33d8b452383d5f6364	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-25 14:27:20.269
c74cd8ba6f79439601c46f310	cecfb1075fbca78c6ac0342c8	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-25 14:27:23.802
cff4264ec12a7bcffad411e5d	c70d7cfbe99b0f8e9a66fc219	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-25 14:28:46.944
c3f417672b7706af2c7170ea5	c0fe5c9f4a90965560c40090a	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-25 14:29:42.038
c22ab5265170ecf7b918a741e	c7fbe02271e3a9bdc9b11409a	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-25 14:31:37.043
caa821069f78268fd3e753cab	c355a5d1d06c5b3139fc5cfed	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-25 14:34:13.067
cc2488a06f4b807976b79f152	c1899d5f1664e31c79a220978	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-25 14:36:13.755
ce51edf1f718961ed7dd7119c	c829b91ae153c8be7ee54a18d	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-26 07:57:41.482
c1db6b8cd01b1cbf3b053eeea	cce827b1cdadb7a04d12aec89	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-26 08:05:08.145
cb8cb142e9a8c719ee5dbda73	c5f1b996e3d2cbd5410aa4796	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-26 09:45:30.503
c1b00e0e5dc006b37c094805b	c7a9649db83356b6ad60bff69	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-27 10:12:11.516
ccc1298d429a68e39a2fe3d21	cbbaeb6510a1386ccd6d321af	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-27 12:59:39.677
cdf2e97092c4bce6c6209ad40	cd5fedc27cf16833a2787a7ba	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-27 13:02:06.663
c1db7701da8299745e0ac0375	c6cdc049e68dbabb1272f37ed	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-27 13:06:23.581
cfaa743692122791724755246	c086fa3a1b75f4a2774ebe206	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-27 13:07:28.613
c5a2fd77a06e0dec2b61b8f11	ce14a7e40bab5875f2d84a8e7	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-27 13:11:17.154
c49bb447f931e1d810a7f141b	cc9bf4ed6a20f991aecce3b5f	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-27 13:12:26.828
c5de3ac9237041cca49bcb5ef	ce9e8fae8e744a64ebace6929	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-27 13:13:15.245
ca6f16256638c80718bdadab7	c9461fa88d629f240668d3be6	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to LOST	2026-08-30 18:48:07.047
cd0b2b9a7e5dd033369a73728	cecfb1075fbca78c6ac0342c8	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to CONTACTED	2026-08-30 19:00:44.946
cf648b9438d9e31113b727209	cecfb1075fbca78c6ac0342c8	c2fc583a2caf72b9c98439bf1	STATUS_CHANGE	Status changed to CONTACTED	2026-08-30 19:00:48.799
cb561f879a6565d0351e56887	c7ba614dd261455128ed0257e	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 11:39:30.298
cb26233cabfcc583415226d0c	c88383f024cfdcd16fef1bfe0	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 11:42:16.76
c5523370d0bc0bb80ce651936	c64f14f8976ef0368137a9901	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 11:44:54.561
cff3c9f63e70f2cf5d6539c31	c782493d5e190435b9d0ca395	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 11:50:59.068
c5beac6550c736f604201afd7	c966398578fff47b5224d7497	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 11:52:16.935
c48696059830a583a483cdc32	cfb5e093aab0aee44b9f765b7	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 11:54:41.298
c9976772b0ebe9148e2b501e1	ca192d111a15ea67614f50a81	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 11:56:28.721
cfc9298cd19422961e7bf4fa4	c92016d04a65d134032caba0b	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 11:58:01.836
c0e5932468fe7712f99a22559	ce861e27b4e5d02d2ffa6de95	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 11:59:57.117
c2dba44750312bdcd2464f4fb	c50135f8b998d290bdfc5e770	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 12:01:17.565
c52a82855ce2291e87053ccb3	c5aecb4dc8d2a902ff836aa66	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 12:02:07.732
cc41dadb6f62883dd1a638716	cb757b89777f4f6d9b3cc0773	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 12:02:53.326
c3d44e02b1a5a165dc2d1f3ac	c2dbdf4648c8681cb60962fb6	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 12:04:58.29
cf1a00f3f38e4fbf8e7856a82	c8cae7acd81f38531fe3ab7da	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 12:06:37.384
cfa2161c6256770ed615c755c	c5fc6522688ad730a858a8d6c	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 12:07:49.45
c9913fb09cbb5cb5685965a8e	c4e1e5f86d1ef52075654a4ce	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 12:09:15.645
cabeff584efedc7009e99deb5	cba52044ffa1af1a7c67f9cb7	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 12:10:24.516
c3a81c100360c740e93031179	c8599c22c4b34de6c2f7e9d6a	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-08-31 12:11:21.42
cc484d575a2c98ea94dbd8fed	ce5f475e40f08346546043cde	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-09-02 07:48:34.758
ce743bfbd7f348159f338ad8d	c95cfbdaddef7cdab64d4b637	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-09-02 08:54:51.42
cabf21ba02f57ddc5c8cbe68b	c01c93bebaf844525bf5cb970	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-09-02 08:57:27.39
cff8eafab019e44909f1a0da1	c074090383cc09ff14cfbf39a	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-09-02 09:07:14.454
cb9e012f9bd1923ab0ff85dc5	ca2691b66da7af0df9b1abd95	c8e448e0c73bdbce927b2145d	NOTE	Lead created	2026-09-03 16:14:36.31
\.


--
-- Data for Name: Notification; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Notification" (id, type, title, message, "jobId", "userId", channel, "isRead", "readAt", "orgId", "createdAt") FROM stdin;
\.


--
-- Data for Name: NotificationPreferences; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."NotificationPreferences" (id, "userId", "notifyStatusChange", "notifyApprovalNeeded", "notifyJobAssigned", "notifyEstimateSubmitted", "notifyPaymentReceived", "notifyPayoutGenerated", "notifyTimelineUpdated", "notifyDelayNote", "notifyStockAlert", "notifyJobCreated", "notifyRepairRequest", "notifyQuotationStatus", "notifyLeadStatus", "notifyPurchaseRequest", "notifyStockMovement", "notifyFieldVisit", "notifyCreditNote", "whatsappEnabled", "emailEnabled", "createdAt", "updatedAt") FROM stdin;
c8e9fe43cc13c95ae0bb04c16	c2fc583a2caf72b9c98439bf1	t	t	t	t	t	t	t	t	t	t	t	t	t	t	t	t	t	t	f	2026-04-11 15:04:56.252	2026-04-11 15:24:16.287
c426fd67a528f8ad44bdfcbce	c49534bf360c86136c6c382b0	t	t	t	t	t	t	t	t	t	t	t	t	t	t	t	t	t	t	f	2026-04-13 08:43:54.237	2026-04-13 08:43:54.237
\.


--
-- Data for Name: OneTimeExternalTechAssignment; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."OneTimeExternalTechAssignment" (id, "jobId", "technicianName", phone, specialization, "agreedRepairCost", "partsNotes", "expectedPartsCost", "assignedAt", "expectedReturnAt", "returnedAt", instructions, "progressNotes", "finalOutcome", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: OrgFeatureEntitlement; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."OrgFeatureEntitlement" (id, "orgId", feature, enabled, "limitValue", "metadataJson", "startsAt", "endsAt", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: OrgModuleGrant; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."OrgModuleGrant" ("orgId", module) FROM stdin;
org_eis_01	COMPLAINTS
org_eis_01	FIELD
org_eis_01	INVENTORY
org_eis_01	INVOICING
org_eis_01	JOBS
org_eis_01	POS
org_eis_01	PURCHASE_ORDERS
org_eis_01	REPORTS
org_eis_01	SALES
org_eis_01	TARGETS
\.


--
-- Data for Name: OrgSubscriptionEvent; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."OrgSubscriptionEvent" (id, "orgId", provider, "eventType", "providerEventId", plan, status, amount, currency, "payloadJson", "occurredAt", "createdAt") FROM stdin;
\.


--
-- Data for Name: OrgUsageSnapshot; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."OrgUsageSnapshot" (id, "orgId", "periodKey", metric, value, "capturedAt", "metadataJson") FROM stdin;
\.


--
-- Data for Name: OrgWhatsAppConfig; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."OrgWhatsAppConfig" ("orgId", "businessNumber", "phoneNumberId", "accessToken", "businessAccountId", provider, "atApiKey", "atUsername", "atSenderId", "smsFallback", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Organization; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Organization" (id, name, slug, plan, "isActive", "billingStatus", "flwCustomerId", "flwSubscriptionId", "flwPlanId", "trialEndsAt", "planRenewsAt", "planCancelledAt", "aiModel", "baseCurrency", "supportedCurrencies", "createdAt", "updatedAt") FROM stdin;
org_eis_01	Eagle Info Solutions	eagle-info-solutions	ENTERPRISE	t	ACTIVE	\N	\N	\N	\N	\N	\N	\N	UGX	UGX	2026-05-23 15:46:03	2026-05-23 15:46:03
\.


--
-- Data for Name: OutboundMessage; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."OutboundMessage" (id, channel, status, type, "to", subject, body, "templateKey", "templateVars", "metaTemplateName", "metaTemplateLanguage", "metaTemplateVars", provider, "providerMessageId", "providerDeliveryStatus", "providerDeliveryAt", "providerDeliveryErrorCode", "providerDeliveryError", "attemptCount", "lastAttemptAt", "nextAttemptAt", "sentAt", "lastErrorCode", "lastError", "lockedAt", "repairRequestId", "jobId", "invoiceId", "clientId", "reminderStage", "orgId", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Part; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Part" (id, sku, name, manufacturer, "unitCost", "sellingPrice", category, description, taxable, "taxRate", "baseUom", "saleUom", "purchaseUom", "saleUomFactor", "purchaseUomFactor", "qtyOnHand", "qtyReserved", "reorderLevel", "isActive", "orgId", "createdAt", "updatedAt", "shortDescription") FROM stdin;
c62bd465a4287f03784d249f1	SKU-0001	Laptop charger 65W Type-C	Apple	9450.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	0.000	0	50	f	org_eis_01	2026-05-28 20:16:58.586	2026-08-04 20:02:54.377	\N
cf52ec9be7a0b1bc0fb7c453a	SKU-0002	Laptop charger 45W small pin	Accessories	126000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	0.000	0	5	f	org_eis_01	2026-05-29 10:51:00.828	2026-08-04 20:04:45.436	\N
c2d0dc455d9044df4cdcedf22	SKU-0003	Phone cable USB-C 1m	Dell	1062500.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	0.000	0	1	t	org_eis_01	2026-06-05 13:28:18.579	2026-07-07 14:00:51.719	\N
ce2c2b04ef6f9d1fc05cc8ce6	SKU-0004	HDMI cable 2m	Samsung	1560000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	0.000	0	1	t	org_eis_01	2026-06-05 13:30:13.712	2026-07-07 13:59:14.898	\N
c8b6923bdb1503abcc2483f73	SKU-0005	Wireless mouse	Samsung	562500.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	0.000	0	0	t	org_eis_01	2026-06-05 13:31:44.597	2026-07-04 08:38:36.276	\N
c35808c5b027e7f921668bbdd	SKU-0006	USB keyboard	Generic	630000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	1	t	org_eis_01	2026-06-05 13:33:14.772	2026-06-05 13:35:11.595	\N
c83d45014b51ec9f929713452	SKU-0007	Laptop bag 15 inch	Samsung	950000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 13:36:44.097	2026-06-05 13:37:11.509	\N
cfdcf60cce12b0b26ddcfe0d1	SKU-0008	Laptop sleeve 13 inch	Apple	1740000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 13:38:36.03	2026-06-05 13:38:49.96	\N
c51fe1590dbf27c342582257b	SKU-0009	Screen protector	Samsung	1365000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 13:41:21.057	2026-06-05 13:41:43.237	\N
c5c76a030d4cc9f379112755f	SKU-0010	Power cable	Samsung	385000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	0.000	0	0	t	org_eis_01	2026-06-05 13:46:00.267	2026-07-04 09:25:40.143	\N
c19b668e964fb09b72647d7f8	SKU-0011	USB hub 7 in 1	Accessories	1860000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 13:47:44.903	2026-06-05 13:48:09.853	\N
ceca7991193470b31f3500099	SKU-0012	Memory 8GB DDR4	Generic	750000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 13:49:17.873	2026-06-05 13:49:57.509	\N
cd32d03e4d2557dcc623ea28d	SKU-0013	Memory 16GB DDR4	Dell	840000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	3.000	0	1	t	org_eis_01	2026-06-05 13:58:33.119	2026-06-05 14:04:12.874	\N
c82f0f968cca63f5b874a3961	SKU-0014	SSD 256GB	Dell	2363500.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:02:04.84	2026-06-05 14:03:49.168	\N
c55b5a223df8af71a532404cd	SKU-0015	SSD 512GB NVMe	Dell	1250000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:06:04.717	2026-06-05 14:11:24.179	\N
c90ffe39fc5ea187b24566ac5	SKU-0016	Hard drive 1TB	Apple	700000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:07:27.549	2026-06-05 14:07:55.53	\N
cd27350a0e16ad045d9b9916e	SKU-0017	Laptop battery 4 cell	Samsung	1400000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:10:06.215	2026-06-05 14:10:38.038	\N
c48315e1a439637c69eb8f9cb	SKU-0018	Laptop keyboard UK	Dell	2400000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:13:57.985	2026-06-05 14:14:29.037	\N
c1c12fdb56d6c0795501dc2da	SKU-0019	Phone screen OLED	Generic	3262500.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:16:03.777	2026-06-05 14:16:49.699	\N
c255b2920e809d1e06ffa61fe	SKU-0020	Phone battery	Accessories	2828000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:18:06.137	2026-06-05 14:18:27.787	\N
cf7eac552ec8405ea0bd885cd	SKU-0021	Refurbished laptop i5 8/256	Apple	774000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:20:14.611	2026-06-05 14:20:40.933	\N
c3458704d5fc378453cd2a523	SKU-0022	Refurbished laptop i7 16/512	Accessories	1300000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:22:35.162	2026-06-05 14:23:08.363	\N
ccb49f072bf1ceb2ed30fa34b	SKU-0023	Mini PC i5 8/512	Samsung	1700000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:27:25.616	2026-06-05 14:27:44.706	\N
c8a188bfecb290efe34616e93	SKU-0024	Desktop tower i3 8/256	Dell	1525000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:29:23.763	2026-06-05 14:29:43.017	\N
c7553d6170420f5eb3103c3ee	SKU-0025	Monitor 24 inch	Accessories	4480000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	0.000	0	0	t	org_eis_01	2026-06-05 14:30:56.799	2026-09-08 10:17:30.466	\N
c534677351bd241e88c7c31a0	SKU-0026	Webcam 1080p	Samsung	6240000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:34:58.6	2026-06-05 14:35:19.19	\N
cfe63100fc34bb8b4ce4e6924	SKU-0027	Printer ink black	Apple	8640000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:36:01.772	2026-06-05 14:36:44.153	\N
c8903a810125d953c22770deb	SKU-0028	Router dual band	Dell	680000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:41:14.599	2026-06-05 14:43:33.598	\N
c6883050d6134b7bfaa564f8c	SKU-0029	3 pin plug	Samsung	1820000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	2.000	0	0	t	org_eis_01	2026-06-05 14:42:14.225	2026-06-05 14:43:46.913	\N
c7eca184371ced773a211789c	SKU-0030	Laptop stand	Samsung	392250.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	2.000	0	0	t	org_eis_01	2026-06-05 14:45:27.157	2026-06-05 14:45:50.698	\N
cea4f0ebc0855c617ae033942	SKU-0031	Laptop charger 65W Type-C (B)	Apple	60500.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	2.000	0	0	t	org_eis_01	2026-06-05 14:46:48.82	2026-06-05 14:47:08.719	\N
cb502215325f3586eb5bd58ce	SKU-0032	Laptop charger 45W small pin (B)	Apple	412500.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:49:03.784	2026-06-05 14:49:27.775	\N
cefe05819da0b330a31b65399	SKU-0033	Phone cable USB-C 1m (B)	Apple	46800.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	0.000	0	0	t	org_eis_01	2026-06-05 14:50:25.702	2026-09-05 13:06:03.971	\N
ce2a008bc990a653df9ad84a6	SKU-0034	HDMI cable 2m (B)	Dell	75000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	5.000	0	1	t	org_eis_01	2026-06-05 14:51:31.55	2026-06-05 14:51:52.48	\N
c5490b67d13f3d7ac1c76f5a8	SKU-0035	Wireless mouse (B)	Accessories	279000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:52:52.223	2026-06-05 14:53:27.927	\N
ca530f25118c29ec4641a9a82	SKU-0036	USB keyboard (B)	Samsung	182250.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:54:42.511	2026-06-05 14:55:05.87	\N
c7f2451da81b4051c8b723b9e	SKU-0037	Laptop bag 15 inch (B)	Dell	70000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:56:37.712	2026-06-05 14:57:05.949	\N
cd0ee25a50e4ea1829c02ebaf	SKU-0038	Laptop sleeve 13 inch (B)	Accessories	454500.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:58:19.178	2026-06-05 14:58:38.491	\N
cb732a26f3ef1c0abb1f39c9a	SKU-0039	Screen protector (B)	Apple	858500.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 14:59:38.609	2026-06-05 14:59:57.892	\N
c5bad20931c3287142bba0005	SKU-0040	Power cable (B)	Dell	21000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	19.000	0	10	t	org_eis_01	2026-06-05 15:01:24.514	2026-06-06 15:47:28.586	\N
c74f742071b35144ffbc728d3	SKU-0041	USB hub 7 in 1 (B)	Samsung	35000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	2.000	0	0	t	org_eis_01	2026-06-05 15:03:31.041	2026-06-05 15:03:56.999	\N
cfa61e995d2e0fc7e69c6a6c9	SKU-0042	Memory 8GB DDR4 (B)	Generic	850000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 15:06:18.588	2026-06-05 15:14:52.565	\N
ce5637de3039ab20f16a6b740	SKU-0043	Memory 16GB DDR4 (B)	Accessories	875000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-06-05 15:08:39.804	2026-06-05 15:12:47.938	\N
c99eb418a6510bd1b81e77f59	SKU-0044	SSD 256GB (B)	Generic	1200000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	2.000	0	0	t	org_eis_01	2026-06-05 15:09:53.309	2026-06-05 15:10:29.022	\N
ccacab1a09f592a52b6334650	SKU-0045	SSD 512GB NVMe (B)	Apple	45000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	37.000	0	10	t	org_eis_01	2026-06-05 15:11:45.696	2026-06-06 15:45:18.431	\N
c062d4c41d0dfc6b81444cc0b	SKU-0046	Hard drive 1TB (B)	\N	44175.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	47.000	0	10	t	org_eis_01	2026-07-04 07:50:18.435	2026-08-18 18:37:53.773	\N
c6af2bf62fe5f9d208cff4658	SKU-0047	Laptop battery 4 cell (B)	Accessories	48880.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	43.000	0	10	t	org_eis_01	2026-07-04 07:56:05.469	2026-08-07 16:57:45.331	\N
c1a5e6ac3ca4fc1802f98afd8	SKU-0048	Laptop keyboard UK (B)	Dell	636000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	83.000	0	10	t	org_eis_01	2026-07-04 07:58:50.946	2026-08-30 08:01:05.6	\N
cdca4df4fded83eb30d64174a	SKU-0049	Phone screen OLED (B)	Generic	63690.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	20.000	0	10	t	org_eis_01	2026-07-04 08:02:42.02	2026-07-04 08:03:50.413	\N
cc9f6c07f4519b991fd7ab111	SKU-0050	Phone battery (B)	Generic	57900.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	38.000	0	10	t	org_eis_01	2026-07-04 08:07:34.3	2026-07-04 08:08:08.475	\N
cf81516e3fee4339994545f6e	SKU-0051	Refurbished laptop i5 8/256 (B)	Accessories	32810.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	40.000	0	10	t	org_eis_01	2026-07-04 08:09:18.35	2026-07-04 08:09:46.44	\N
c84a39e99b1f8512e4a2aee9e	SKU-0052	Refurbished laptop i7 16/512 (B)	Dell	17050.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	295.000	0	10	t	org_eis_01	2026-07-04 08:11:34.721	2026-07-04 08:18:07.306	\N
c1a37fb9b8b77f52a72001623	SKU-0053	Mini PC i5 8/512 (B)	Dell	2100.00	14000.00	\N	\N	t	\N	\N	\N	\N	\N	\N	991.000	0	10	t	org_eis_01	2026-07-04 08:20:39.52	2026-09-05 13:01:18.708	\N
cacbf6dd5c5c71266ebc2f3fb	SKU-0054	Desktop tower i3 8/256 (B)	Apple	2200.00	11000.00	\N	\N	t	\N	\N	\N	\N	\N	\N	996.000	0	10	t	org_eis_01	2026-07-04 08:25:54.532	2026-08-30 08:08:14.66	\N
c7ca9d27a3a9d232e9842ba7a	SKU-0055	Monitor 24 inch (B)	Dell	36750.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	99.000	0	10	t	org_eis_01	2026-07-04 08:32:06.851	2026-07-04 08:33:29.841	\N
cc5a8bd6a132b265253483343	SKU-0056	Webcam 1080p (B)	Accessories	17850.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	220.000	0	10	t	org_eis_01	2026-07-04 08:37:30.053	2026-07-04 08:39:21.595	\N
c8c650fa9b263e6d3d40c78fe	SKU-0057	Printer ink black (B)	Generic	63050.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	50.000	0	10	t	org_eis_01	2026-07-04 08:42:05.657	2026-07-04 08:42:40.498	\N
c6e1f6eff43044df7fea5c3ba	SKU-0058	Router dual band (B)	Samsung	50925.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	48.000	0	10	t	org_eis_01	2026-07-04 08:43:48.788	2026-07-04 08:44:17.799	\N
c5596a44b9752dc853c4b4bd3	SKU-0059	3 pin plug (B)	Dell	33950.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	48.000	0	10	t	org_eis_01	2026-07-04 08:46:16.732	2026-09-05 13:35:33.261	\N
c045c496541b037a5fe60095f	SKU-0060	Laptop stand (B)	Accessories	115600.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	30.000	0	10	t	org_eis_01	2026-07-04 08:50:05.564	2026-07-04 08:50:29.956	\N
c8fa50364b2fd0e5d8b8e484b	SKU-0061	Laptop charger 65W Type-C (C)	Apple	118800.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	20.000	0	10	t	org_eis_01	2026-07-04 08:54:58.271	2026-07-04 08:55:49.185	\N
c854390916b5c20acdc35ab4d	SKU-0062	Laptop charger 45W small pin (C)	Samsung	73500.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	20.000	0	10	t	org_eis_01	2026-07-04 08:57:22.937	2026-07-04 08:58:29.195	\N
c4e57210059cafe667f0be72b	SKU-0063	Phone cable USB-C 1m (C)	Samsung	21850.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	49.000	0	10	t	org_eis_01	2026-07-04 09:04:01.383	2026-07-07 14:10:28.623	\N
ca21edc79340f2d92f05196a6	SKU-0064	HDMI cable 2m (C)	Generic	23100.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	39.000	0	10	t	org_eis_01	2026-07-04 09:07:57.44	2026-09-05 13:40:15.753	\N
c2e6fd349c9e13ad1ccc0380b	SKU-0065	Wireless mouse (C)	Apple	28600.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	33.000	0	10	t	org_eis_01	2026-07-04 09:10:32.506	2026-07-04 09:10:59.901	\N
c298e284ff908e8c4c616fe35	SKU-0066	USB keyboard (C)	Samsung	23750.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	10.000	0	5	t	org_eis_01	2026-07-04 09:13:00.155	2026-09-05 13:38:38.004	\N
c8a5d23091f6c707cf40711e0	SKU-0067	Laptop bag 15 inch (C)	Accessories	15750.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	49.000	0	10	t	org_eis_01	2026-07-04 09:15:07.428	2026-07-07 14:11:00.936	\N
c09e01e7d307c6a774fb2fb18	SKU-0068	Laptop sleeve 13 inch (C)	Dell	3750.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	185.000	0	10	t	org_eis_01	2026-07-04 09:17:28.044	2026-09-05 13:03:00.366	\N
c062972acf532a6f054d2f65e	SKU-0069	Screen protector (C)	\N	1870000.00	\N	\N	\N	t	\N	\N	\N	\N	\N	\N	0.000	0	1	t	org_eis_01	2026-08-14 10:26:54.858	2026-08-14 10:26:54.858	\N
c807a7b652e670d714aa2e154	SKU-0070	Power cable (C)	\N	560000.00	700000.00	\N	\N	t	18.000000	\N	\N	\N	\N	\N	0.000	0	0	t	org_eis_01	2026-08-18 17:45:59.906	2026-08-18 18:34:23.824	\N
cfd763b3cae2a6b234d44a2c6	SKU-0071	USB hub 7 in 1 (C)	\N	1595000.00	2175000.00	\N	\N	t	18.000000	\N	\N	\N	\N	\N	5.000	0	1	t	org_eis_01	2026-08-18 17:48:34.064	2026-08-18 17:48:34.064	\N
cfe24e5edcb074180bfc0fb34	SKU-0072	Memory 8GB DDR4 (C)	\N	575000.00	1725000.00	\N	\N	t	18.000000	\N	\N	\N	\N	\N	1.000	0	0	t	org_eis_01	2026-08-18 17:50:10.088	2026-08-18 17:50:10.088	\N
c57e7312554a9073f669acc0b	SKU-0073	Memory 16GB DDR4 (C)	\N	\N	\N	\N	\N	t	18.000000	\N	\N	\N	\N	\N	0.000	0	0	t	org_eis_01	2026-08-27 05:28:27.993	2026-08-27 05:28:27.993	\N
c7bb30167a75648cb992d4bae	SKU-0074	SSD 256GB (C)	\N	\N	\N	\N	\N	t	18.000000	\N	\N	\N	\N	\N	0.000	0	0	t	org_eis_01	2026-08-27 05:28:56.868	2026-08-27 05:28:56.868	\N
c88b4443d89dc29efd643e1ec	SKU-0075	SSD 512GB NVMe (C)	\N	1150000.00	1840000.00	\N	\N	t	18.000000	\N	\N	\N	\N	\N	0.000	0	0	t	org_eis_01	2026-08-27 21:03:34.08	2026-08-27 21:15:44.272	\N
c007fb69406c35e6067b81299	SKU-0076	Hard drive 1TB (C)	\N	2125000.00	2875000.00	\N	\N	t	18.000000	\N	\N	\N	\N	\N	0.000	0	0	t	org_eis_01	2026-08-27 21:12:43.956	2026-08-27 21:12:43.956	\N
\.


--
-- Data for Name: PartLocationStock; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PartLocationStock" (id, "orgId", "partId", "locationId", "qtyOnHand", "qtyReserved", "updatedAt") FROM stdin;
\.


--
-- Data for Name: PartReservation; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PartReservation" (id, "jobId", "partId", quantity, status, "unitCostSnapshot", "reservedById", "reservedAt", "consumedAt", "releasedAt", note) FROM stdin;
\.


--
-- Data for Name: PartStockTransaction; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PartStockTransaction" (id, "partId", type, quantity, reason, "orgId", "locationId", "unitCost", "sourceType", "sourceId", "jobId", "saleId", "createdById", "createdAt") FROM stdin;
c0be591c60831021975ca2814	c62bd465a4287f03784d249f1	IN	20000.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-05-28 20:17:54.825
cb8a4617f3995f559c09cd936	cf52ec9be7a0b1bc0fb7c453a	IN	19.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-05-29 10:51:41.37
c82865dd6d2ae907b1a383eab	c2d0dc455d9044df4cdcedf22	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 13:28:53.365
c2b3a592a5905f06ee9dc120f	ce2c2b04ef6f9d1fc05cc8ce6	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 13:30:38.578
c6483e0cc64d7303fbf0a25ab	c8b6923bdb1503abcc2483f73	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 13:31:56.126
c3476d0cfbfd84054437b23f6	c35808c5b027e7f921668bbdd	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 13:35:11.664
c9678db3f3b16d6c0af4d8b1f	c83d45014b51ec9f929713452	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 13:37:11.576
cf1df65069cfe3d268415dc47	cfdcf60cce12b0b26ddcfe0d1	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 13:38:50.035
c4578c67d6e3098e1445d6ecf	c51fe1590dbf27c342582257b	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 13:41:43.315
ce81e5d53ea799e3b159f84d2	c5c76a030d4cc9f379112755f	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 13:46:25.517
c5e167aa7f9faefaf3fd03a65	c19b668e964fb09b72647d7f8	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 13:48:09.927
c5c02395227d56cd3c23a6800	ceca7991193470b31f3500099	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 13:49:57.575
c711ea80542fc865627a60fdd	cd32d03e4d2557dcc623ea28d	IN	3.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 13:58:57.315
cf96bbae1d77131160b2e3859	c82f0f968cca63f5b874a3961	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:02:55.816
c1a32f04f29fc0d13a7b80c4d	c55b5a223df8af71a532404cd	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:06:27.011
c274c77aeca012e53d72bf5c8	c90ffe39fc5ea187b24566ac5	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:07:55.595
ca894f26424c720b89ee1ace4	cd27350a0e16ad045d9b9916e	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:10:38.105
c8ae67a76498a9231e557f216	c48315e1a439637c69eb8f9cb	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:14:29.112
c139845743f809b2f3b851c74	c1c12fdb56d6c0795501dc2da	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:16:49.773
cbb65c1755fbe6244870480a1	c255b2920e809d1e06ffa61fe	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:18:27.853
c23cd7a1e46ba4f1bc4a08694	cf7eac552ec8405ea0bd885cd	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:20:41.01
c6cdb1de7264cef3acb0c7f0e	c3458704d5fc378453cd2a523	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:23:08.429
c90757592040f3558b7a2562c	ccb49f072bf1ceb2ed30fa34b	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:27:44.777
ccbaa0b0fb2af41fa698038bb	c8a188bfecb290efe34616e93	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:29:43.09
cf57ba47f86618302d9a85f86	c7553d6170420f5eb3103c3ee	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:31:21.284
c30dbd5232dd434b1cfea5f30	c534677351bd241e88c7c31a0	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:35:19.257
c09f2ed400185f0e977af75b2	cfe63100fc34bb8b4ce4e6924	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:36:44.224
cbe14e5663860e4bdc2e1238a	c8903a810125d953c22770deb	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:43:33.658
c83ec0e55ffa48ad3f65f56e8	c6883050d6134b7bfaa564f8c	IN	2.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:43:46.978
c76b6d12072ccda4e4fcd00af	c7eca184371ced773a211789c	IN	2.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:45:50.766
c058049268b7b9025667caa31	cea4f0ebc0855c617ae033942	IN	2.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:47:08.783
c2e87c3e957f01eba09b317ab	cb502215325f3586eb5bd58ce	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:49:27.844
c0694eb0162e8dc8703ac4d3b	cefe05819da0b330a31b65399	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:50:46.174
c00d150b3baa70c1f64961a46	ce2a008bc990a653df9ad84a6	IN	5.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:51:52.565
cdc4e014ca9f055f317eef033	c5490b67d13f3d7ac1c76f5a8	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:53:27.998
cedaae6e4c877e14caf920fbd	ca530f25118c29ec4641a9a82	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:55:05.943
cb0e8ec180a3816143472bb92	c7f2451da81b4051c8b723b9e	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:57:06.024
cfc8b1d3d8dcfdb12309db03d	cd0ee25a50e4ea1829c02ebaf	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:58:38.563
c8e8407404c3b6ccb3f611f72	cb732a26f3ef1c0abb1f39c9a	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 14:59:57.962
c42a393bc088c8518d19b9dc8	c5bad20931c3287142bba0005	IN	19.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:01:46.398
cf7e7735e4f5d0b6ef6b4d103	c5bad20931c3287142bba0005	IN	19.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:01:57.565
c9fa40e7cbeef3ee9664d5386	c74f742071b35144ffbc728d3	IN	2.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:03:57.078
c731640d1f98cb81bc77a1cd7	cfa61e995d2e0fc7e69c6a6c9	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:06:36.909
c6a121d9621d1606e6df15f15	ce5637de3039ab20f16a6b740	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:08:59.844
c97410abbe8d6cf083b12dc01	c99eb418a6510bd1b81e77f59	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:10:16.73
cd431595cbbed442fb6981ef2	c99eb418a6510bd1b81e77f59	IN	1.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:10:29.096
c95f4ee7aab7e59af6e592975	ccacab1a09f592a52b6334650	IN	44.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:12:09.873
c0d530cd972a430e659658825	c8b6923bdb1503abcc2483f73	OUT	1.000	POS sale item (Wireless mouse)	org_eis_01	\N	\N	\N	\N	\N	c758349c188f5c955110e076b	\N	2026-06-05 15:20:34.728
c93aa109f52ff3bfbed53dc72	ccacab1a09f592a52b6334650	IN	37.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-06 07:46:34.932
c7d250270d48cc47114b0c7fd	ccacab1a09f592a52b6334650	IN	37.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-06 07:46:43.533
cd4fab1c2ce09e3fd23553795	ccacab1a09f592a52b6334650	ADJUST	81.000	Stock adjustment	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-06 15:45:18.514
c567c275e511e7ee35f4fda30	c5bad20931c3287142bba0005	ADJUST	19.000	Stock adjustment	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-06-06 15:47:28.666
c988cc2821b057660f450f730	c062d4c41d0dfc6b81444cc0b	IN	50.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 07:52:43.186
c3c2b2a59137b845b18d6f2dc	c062d4c41d0dfc6b81444cc0b	ADJUST	2.000	Stock adjustment	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 07:53:31.319
c313cb412af7eb63472f14573	c6af2bf62fe5f9d208cff4658	IN	50.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 07:57:11.387
c56480780d44be93ce4ca4a7b	c1a5e6ac3ca4fc1802f98afd8	IN	87.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:00:36.232
cf2326b8422ef99704c8482fc	cdca4df4fded83eb30d64174a	IN	20.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:03:50.496
c7f475a001a581c15475b8801	cc9f6c07f4519b991fd7ab111	IN	38.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:08:08.546
c9f00f887125dc9564f2853eb	cf81516e3fee4339994545f6e	IN	40.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:09:46.519
c27616318601fddc4e141172c	c84a39e99b1f8512e4a2aee9e	IN	295.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:12:58.833
c15e00129b9bf975d7a658d06	c1a37fb9b8b77f52a72001623	IN	995.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:21:06.419
c59f72a96d585afa876a7b46b	cacbf6dd5c5c71266ebc2f3fb	IN	996.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:27:53.906
ce815d857a9db08e69403cc59	c7ca9d27a3a9d232e9842ba7a	IN	99.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:32:41.766
ca007b5faa61b6516b2f12d40	c7ca9d27a3a9d232e9842ba7a	IN	99.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:32:45.842
ce577752163df4de7a9b28c8f	c7ca9d27a3a9d232e9842ba7a	ADJUST	99.000	Stock adjustment	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:33:18.362
c6bf4d1d4b442fd0a8cc0e3b6	c8b6923bdb1503abcc2483f73	IN	220.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:37:58.485
c71eb1daa58c44589c0e7358b	c8b6923bdb1503abcc2483f73	ADJUST	220.000	Stock adjustment	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:38:36.358
c0b0bce7bb0634d082ca635ee	cc5a8bd6a132b265253483343	IN	220.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:39:01.925
cb9c1f2d30a8f5ba3c771a1a4	c8c650fa9b263e6d3d40c78fe	IN	50.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:42:40.568
cccd08bbfa5dcf0ca45153fc1	c6e1f6eff43044df7fea5c3ba	IN	48.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:44:17.887
c92e0c7043afba202bb3ece74	c5596a44b9752dc853c4b4bd3	IN	50.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:46:50.146
c45621e335a5574f54802d69d	c045c496541b037a5fe60095f	IN	30.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:50:30.023
cef9b1443094e8da58f203a7b	c8fa50364b2fd0e5d8b8e484b	IN	20.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:55:49.264
c58177354bf7163a779d1cf21	c854390916b5c20acdc35ab4d	IN	20.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 08:58:29.27
c56a3c35fd0f535492ef6d6f4	c4e57210059cafe667f0be72b	IN	50.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 09:04:40.156
cd2a1533fdbff955e18661dfc	ca21edc79340f2d92f05196a6	IN	45.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 09:08:32.551
cbd0b3e45135c09e425f9d159	c2e6fd349c9e13ad1ccc0380b	IN	33.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 09:10:59.966
cad40658ad76e1a4a9036cd72	c298e284ff908e8c4c616fe35	IN	11.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 09:13:35.149
cdc9b1ef1d4763b971a7ed820	c8a5d23091f6c707cf40711e0	IN	50.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 09:15:26.738
c43e83c4e70949b037d8d9081	c09e01e7d307c6a774fb2fb18	IN	195.000	\N	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 09:17:52.146
c092bb6791dfc2f92fd54a06b	c5c76a030d4cc9f379112755f	ADJUST	1.000	Stock adjustment	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-07-04 09:25:40.212
c926b0abc7276a79b472d4da3	ce2c2b04ef6f9d1fc05cc8ce6	OUT	1.000	POS sale item (HDMI cable 2m)	org_eis_01	\N	\N	\N	\N	\N	c9630100baf584734557a6091	\N	2026-07-07 13:59:14.98
ce3ef265775cc06eb1d0acc85	c2d0dc455d9044df4cdcedf22	OUT	1.000	POS sale item (Phone cable USB-C 1m)	org_eis_01	\N	\N	\N	\N	\N	c9630100baf584734557a6091	\N	2026-07-07 14:00:51.797
c9c70ec650e7453c319ab671a	c6af2bf62fe5f9d208cff4658	OUT	2.000	POS sale item (Laptop battery 4 cell (B))	org_eis_01	\N	\N	\N	\N	\N	c9630100baf584734557a6091	\N	2026-07-07 14:06:49.564
cd723699b53892676fefef697	c4e57210059cafe667f0be72b	OUT	1.000	POS sale item (Phone cable USB-C 1m (C))	org_eis_01	\N	\N	\N	\N	\N	c9630100baf584734557a6091	\N	2026-07-07 14:07:47.077
c2aa2329def12d159932d394d	ca21edc79340f2d92f05196a6	OUT	1.000	POS sale item (HDMI cable 2m (C))	org_eis_01	\N	\N	\N	\N	\N	c9630100baf584734557a6091	\N	2026-07-07 14:08:21.8
c29d26d0bce49aed05f261530	c09e01e7d307c6a774fb2fb18	OUT	5.000	POS sale item (Laptop sleeve 13 inch (C))	org_eis_01	\N	\N	\N	\N	\N	c9630100baf584734557a6091	\N	2026-07-07 14:09:12.39
c72edb29bd8790f96d08916c1	c4e57210059cafe667f0be72b	IN	1.000	POS sale item (Phone cable USB-C 1m (C))	org_eis_01	\N	\N	\N	\N	\N	c9630100baf584734557a6091	c5204bfc916eb95e5896b0501	2026-07-07 14:09:58.954
c81bc867548d1f5edd401fc54	c4e57210059cafe667f0be72b	OUT	1.000	POS sale item (Phone cable USB-C 1m (C))	org_eis_01	\N	\N	\N	\N	\N	c9630100baf584734557a6091	\N	2026-07-07 14:10:28.695
c0902cf5b0ffecc2a2132a96d	c8a5d23091f6c707cf40711e0	OUT	1.000	POS sale item (Laptop bag 15 inch (C))	org_eis_01	\N	\N	\N	\N	\N	c9630100baf584734557a6091	\N	2026-07-07 14:11:01.011
ce6978883cdcfe0612cec383f	ca21edc79340f2d92f05196a6	OUT	1.000	POS sale item (HDMI cable 2m (C))	org_eis_01	\N	\N	\N	\N	\N	c9630100baf584734557a6091	\N	2026-07-07 14:11:45.806
c2307ee6afeb1b6948e36ff9e	c1a37fb9b8b77f52a72001623	OUT	1.000	POS sale item (Mini PC i5 8/512 (B))	org_eis_01	\N	\N	\N	\N	\N	c1fd70547a7eca98efdb81f3e	\N	2026-07-09 13:31:55.264
c8b4ae7d99c7113ffce85cc91	ca21edc79340f2d92f05196a6	OUT	1.000	POS sale item (HDMI cable 2m (C))	org_eis_01	\N	\N	\N	\N	\N	c3987bab6d910a80d9d79643b	\N	2026-07-09 13:36:44.716
c526810e4ffa552996d134c98	c09e01e7d307c6a774fb2fb18	OUT	1.000	POS sale item (Laptop sleeve 13 inch (C))	org_eis_01	\N	\N	\N	\N	\N	c3987bab6d910a80d9d79643b	\N	2026-07-09 13:37:12.294
ca7c4fe025c019f9d73405347	c62bd465a4287f03784d249f1	ADJUST	20000.000	Stock adjustment	org_eis_01	\N	\N	ADJUSTMENT	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-04 20:02:54.45
c063a901054172ccef5e1c39c	cf52ec9be7a0b1bc0fb7c453a	ADJUST	19.000	Stock adjustment	org_eis_01	\N	\N	ADJUSTMENT	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-04 20:04:45.523
c5f859c2910ae6eb2fdce1b4d	c1a5e6ac3ca4fc1802f98afd8	OUT	3.000	Invoice EIS/INV/2026/0023: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:33.896
c8d902b2e5c44ec5d2a0a4361	c6af2bf62fe5f9d208cff4658	OUT	5.000	Invoice EIS/INV/2026/0023: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:34.039
c39be25ff11fbd21fcfcdf25d	c1a5e6ac3ca4fc1802f98afd8	OUT	3.000	Invoice EIS/INV/2026/0024: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:34.895
cb20e38ce0cd7f9db46e0e8d1	c6af2bf62fe5f9d208cff4658	OUT	5.000	Invoice EIS/INV/2026/0024: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:35.025
ccb20581352933ea2c034ddc0	c1a5e6ac3ca4fc1802f98afd8	OUT	3.000	Invoice EIS/INV/2026/0025: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:36.805
cc24a476f437113205d6a1e6a	c6af2bf62fe5f9d208cff4658	OUT	5.000	Invoice EIS/INV/2026/0025: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:36.939
cd98fd8f7cc1f8dbf009783d4	c1a5e6ac3ca4fc1802f98afd8	OUT	3.000	Invoice EIS/INV/2026/0026: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:37.777
c757844838e5e4300b9a68713	c6af2bf62fe5f9d208cff4658	OUT	5.000	Invoice EIS/INV/2026/0026: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:37.922
c2c63e1827876fc239b534cef	c1a5e6ac3ca4fc1802f98afd8	OUT	3.000	Invoice EIS/INV/2026/0027: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:38.812
c8b73f24f3984db314a65ba21	c6af2bf62fe5f9d208cff4658	OUT	5.000	Invoice EIS/INV/2026/0027: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:38.944
c04bc19653f7c6823bcc36ca0	c1a5e6ac3ca4fc1802f98afd8	OUT	3.000	Invoice EIS/INV/2026/0028: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:39.752
c63c52faa8287bd76eb64089e	c6af2bf62fe5f9d208cff4658	OUT	5.000	Invoice EIS/INV/2026/0028: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:39.878
c7d99663c6c4510e9c8758c20	c1a5e6ac3ca4fc1802f98afd8	OUT	3.000	Invoice EIS/INV/2026/0029: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:40.625
c1934f06ec1ae407550d9958b	c6af2bf62fe5f9d208cff4658	OUT	5.000	Invoice EIS/INV/2026/0029: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:40.758
c829abe338fdcd05917051276	c1a5e6ac3ca4fc1802f98afd8	OUT	3.000	Invoice EIS/INV/2026/0030: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:42.373
c2faad3439cf2f77898067665	c6af2bf62fe5f9d208cff4658	OUT	5.000	Invoice EIS/INV/2026/0030: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:42.51
cfb075894c4385c7336290e23	c1a5e6ac3ca4fc1802f98afd8	OUT	3.000	Invoice EIS/INV/2026/0031: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:43.26
cb7420c812357958063286267	c6af2bf62fe5f9d208cff4658	OUT	5.000	Invoice EIS/INV/2026/0031: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:11:43.407
c38679a5fbd23ffb16316564e	c1a5e6ac3ca4fc1802f98afd8	OUT	3.000	Invoice EIS/INV/2026/0032: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:12:03.525
c0a427994d5c9faa1eed43a32	c6af2bf62fe5f9d208cff4658	OUT	5.000	Invoice EIS/INV/2026/0032: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:12:03.713
c25680aed18e92f295f44587f	c1a5e6ac3ca4fc1802f98afd8	OUT	3.000	Invoice EIS/INV/2026/0033: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:12:04.899
cb2548a5ee93e4b46f002ace7	c6af2bf62fe5f9d208cff4658	OUT	5.000	Invoice EIS/INV/2026/0033: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 11:12:05.121
c9d75f0b67776015f95424b20	c1a5e6ac3ca4fc1802f98afd8	IN	3.000	Invoice EIS/INV/2026/0023 voided: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:35.905
c21a7e1f9d1bbcbe23c333b41	c6af2bf62fe5f9d208cff4658	IN	5.000	Invoice EIS/INV/2026/0023 voided: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:36.153
cb9b93345decb7eb69ae81ec0	c1a5e6ac3ca4fc1802f98afd8	IN	3.000	Invoice EIS/INV/2026/0024 voided: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:37.729
cf5dae2383dfe841a9dcbf2c9	c6af2bf62fe5f9d208cff4658	IN	5.000	Invoice EIS/INV/2026/0024 voided: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:37.934
c5e303edc597f0a44f4f2358a	c1a5e6ac3ca4fc1802f98afd8	IN	3.000	Invoice EIS/INV/2026/0025 voided: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:38.632
cb49b0a3c1593d1c156c41375	c6af2bf62fe5f9d208cff4658	IN	5.000	Invoice EIS/INV/2026/0025 voided: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:38.836
c5377d0b4601f9ff9ed333293	c1a5e6ac3ca4fc1802f98afd8	IN	3.000	Invoice EIS/INV/2026/0026 voided: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:39.606
c1aadf60be4ae1fa3da677b37	c6af2bf62fe5f9d208cff4658	IN	5.000	Invoice EIS/INV/2026/0026 voided: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:39.839
c024ec3b682d40f679676b3e3	c1a5e6ac3ca4fc1802f98afd8	IN	3.000	Invoice EIS/INV/2026/0027 voided: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:40.45
caec3ac6c4462d757e96f2682	c6af2bf62fe5f9d208cff4658	IN	5.000	Invoice EIS/INV/2026/0027 voided: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:40.659
ccbea69ad69223c88eee0873e	c1a5e6ac3ca4fc1802f98afd8	IN	3.000	Invoice EIS/INV/2026/0028 voided: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:41.174
c24dc4bff45ff50fd1213b071	c6af2bf62fe5f9d208cff4658	IN	5.000	Invoice EIS/INV/2026/0028 voided: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:41.381
ce31fc9d35c5f47378daf42b2	c1a5e6ac3ca4fc1802f98afd8	IN	3.000	Invoice EIS/INV/2026/0029 voided: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:41.906
c38c03d79385ded760deb1e31	c6af2bf62fe5f9d208cff4658	IN	5.000	Invoice EIS/INV/2026/0029 voided: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:42.115
c80a98070452a9057f435d04c	c1a5e6ac3ca4fc1802f98afd8	IN	3.000	Invoice EIS/INV/2026/0030 voided: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:43.612
c93c92ef66e29816ba03fbd1d	c6af2bf62fe5f9d208cff4658	IN	5.000	Invoice EIS/INV/2026/0030 voided: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:43.817
cdace349ae4ac9713cd9b0e30	c1a5e6ac3ca4fc1802f98afd8	IN	3.000	Invoice EIS/INV/2026/0031 voided: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:44.456
c792ff7966842f05038d96256	c6af2bf62fe5f9d208cff4658	IN	5.000	Invoice EIS/INV/2026/0031 voided: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:44.671
c1e2342d77ebea5a61144674e	c1a5e6ac3ca4fc1802f98afd8	IN	3.000	Invoice EIS/INV/2026/0032 voided: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:45.189
c3c5e315043472cf0ec114b6c	c6af2bf62fe5f9d208cff4658	IN	5.000	Invoice EIS/INV/2026/0032 voided: Laptop battery 4 cell (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-07 16:57:45.401
c62e60e4f6b5d2c14e60fc86a	c807a7b652e670d714aa2e154	OUT	2.000	POS sale item (Power cable (C))	org_eis_01	\N	\N	\N	\N	\N	c9437b08d0fd2e2a4c0e56dad	\N	2026-08-18 18:29:11.704
c63f029836a0030281e9ed854	c807a7b652e670d714aa2e154	IN	2.000	POS sale item (Power cable (C))	org_eis_01	\N	\N	\N	\N	\N	c9437b08d0fd2e2a4c0e56dad	c5204bfc916eb95e5896b0501	2026-08-18 18:30:09.348
c1327296c4c43dbbe4416c1da	c807a7b652e670d714aa2e154	OUT	2.000	POS sale item (Power cable (C))	org_eis_01	\N	\N	\N	\N	\N	c9437b08d0fd2e2a4c0e56dad	\N	2026-08-18 18:31:22.286
ce6521074f581e5fb5ac95d52	c807a7b652e670d714aa2e154	IN	2.000	POS sale item (Power cable (C))	org_eis_01	\N	\N	\N	\N	\N	c9437b08d0fd2e2a4c0e56dad	c5204bfc916eb95e5896b0501	2026-08-18 18:31:42.768
c902f0630a64d6a07ee2a1430	c807a7b652e670d714aa2e154	OUT	1.000	POS sale item (Power cable (C))	org_eis_01	\N	\N	\N	\N	\N	c9437b08d0fd2e2a4c0e56dad	\N	2026-08-18 18:32:31.399
cc20395b4a936b49c8e577a0f	c807a7b652e670d714aa2e154	IN	1.000	POS sale item (Power cable (C))	org_eis_01	\N	\N	\N	\N	\N	c9437b08d0fd2e2a4c0e56dad	c5204bfc916eb95e5896b0501	2026-08-18 18:33:10.448
c033d37991387164c0b9f41b0	c807a7b652e670d714aa2e154	OUT	2.000	POS sale item (Power cable (C))	org_eis_01	\N	\N	\N	\N	\N	c9437b08d0fd2e2a4c0e56dad	\N	2026-08-18 18:34:23.888
c3dd8f66cd6b03c93e1506aa9	c062d4c41d0dfc6b81444cc0b	OUT	1.000	POS sale item (Hard drive 1TB (B))	org_eis_01	\N	\N	\N	\N	\N	cca5b08f2307f31bfcdce8882	\N	2026-08-18 18:37:53.835
c065eff3505450bf9c97e615e	ca21edc79340f2d92f05196a6	OUT	2.000	POS sale item (HDMI cable 2m (C))	org_eis_01	\N	\N	\N	\N	\N	c813db871a6db919e9e913cab	\N	2026-08-18 18:39:01.301
c404175773e50d847c36d44d5	c09e01e7d307c6a774fb2fb18	OUT	2.000	POS sale item (Laptop sleeve 13 inch (C))	org_eis_01	\N	\N	\N	\N	\N	cb7be23523212569e09d0b546	\N	2026-08-21 07:17:03.555
cae8a4d204b37c00d60e87bb3	c09e01e7d307c6a774fb2fb18	IN	2.000	POS sale item (Laptop sleeve 13 inch (C))	org_eis_01	\N	\N	\N	\N	\N	cb7be23523212569e09d0b546	c49534bf360c86136c6c382b0	2026-08-21 07:17:38.777
cd498c50b35e0cc39fa95dc21	c09e01e7d307c6a774fb2fb18	OUT	2.000	POS sale item (Laptop sleeve 13 inch (C))	org_eis_01	\N	\N	\N	\N	\N	cb7be23523212569e09d0b546	\N	2026-08-21 07:18:08.079
c84439afcbd42d1b79a73d11d	c5596a44b9752dc853c4b4bd3	OUT	1.000	POS sale item (3 pin plug (B))	org_eis_01	\N	\N	\N	\N	\N	c4c5d0846253f3c678244774e	\N	2026-08-21 15:17:53.061
c069598342e78d2cb28c2ee2f	c1a5e6ac3ca4fc1802f98afd8	OUT	1.000	Invoice EIS/INV/2026/0053: Laptop keyboard UK (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-30 08:01:05.672
c756eccb987de19660e9d35f8	c1a37fb9b8b77f52a72001623	OUT	2.000	Invoice EIS/INV/2026/0054: Mini PC i5 8/512 (B)	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-30 08:03:51.542
cab0b95f76e1e6a764d185b0c	c1a37fb9b8b77f52a72001623	OUT	1.000	POS sale item (Mini PC i5 8/512 (B))	org_eis_01	\N	\N	\N	\N	\N	c3c49212ec05000e344a20315	\N	2026-09-05 13:01:18.79
ce26e42f5ec294b35bd97d329	c09e01e7d307c6a774fb2fb18	OUT	2.000	POS sale item (Laptop sleeve 13 inch (C))	org_eis_01	\N	\N	\N	\N	\N	c378d11d985b9ca2917f7529a	\N	2026-09-05 13:03:00.439
c0dfc9ae8bf9e482d73c264ba	cefe05819da0b330a31b65399	OUT	1.000	POS sale item (Phone cable USB-C 1m (B))	org_eis_01	\N	\N	\N	\N	\N	cd32c6b3157f0784afddf68eb	\N	2026-09-05 13:06:04.047
ca3205c84c6f1383c346b5bf6	c5596a44b9752dc853c4b4bd3	OUT	1.000	POS sale item (3 pin plug (B))	org_eis_01	\N	\N	\N	\N	\N	c23d6fea433da4bb3d64b4ced	\N	2026-09-05 13:35:33.324
cabdf990952fdfe78798d83ff	c298e284ff908e8c4c616fe35	OUT	1.000	POS sale item (USB keyboard (C))	org_eis_01	\N	\N	\N	\N	\N	c44183abd6108dc59073dc384	\N	2026-09-05 13:38:38.076
cf7b52e062bfae4590ed96eec	ca21edc79340f2d92f05196a6	OUT	1.000	POS sale item (HDMI cable 2m (C))	org_eis_01	\N	\N	\N	\N	\N	c9119d5169d3e75befb3aa1a6	\N	2026-09-05 13:40:15.826
cd56152fdfbdbf08ee63c5bc6	c7553d6170420f5eb3103c3ee	OUT	1.000	Invoice EIS/INV/2026/0056: Monitor 24 inch	org_eis_01	\N	\N	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	2026-09-08 10:17:30.54
\.


--
-- Data for Name: Payment; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Payment" (id, "orgId", "invoiceId", "saleId", currency, "exchangeRateToBase", amount, method, kind, reference, "receivedAt", "createdById", note, "createdAt") FROM stdin;
c31e29c504c997133c8b60ad0	org_eis_01	c2b0d58ecd2ab20138f15f359	\N	UGX	\N	138000.00	CASH	PAYMENT	\N	2026-06-01 13:14:40.624	c2fc583a2caf72b9c98439bf1	\N	2026-06-01 13:14:40.624
c41d15e3f4b2bc382dd85f2a4	org_eis_01	c1f0f78d5626fbf0d77fb26d6	\N	UGX	\N	247000.00	CASH	PAYMENT	\N	2026-06-01 13:15:15.028	c2fc583a2caf72b9c98439bf1	\N	2026-06-01 13:15:15.028
c063ebbd80da22665f825877f	org_eis_01	ccc40e6c30f119969ce65c650	\N	UGX	\N	1069500.00	CASH	PAYMENT	\N	2026-06-01 13:17:46.384	c2fc583a2caf72b9c98439bf1	\N	2026-06-01 13:17:46.384
cd42fd8bbaca11b9c9fb70d36	org_eis_01	cb7b3aa0cf1e66b6c4a0969b1	\N	UGX	\N	22500.00	CASH	PAYMENT	\N	2026-06-01 13:18:28.614	c2fc583a2caf72b9c98439bf1	\N	2026-06-01 13:18:28.614
c03ce826bd9aec4e2b02b384e	org_eis_01	c948307d53d8e8db3140f04a6	\N	UGX	\N	345000.00	CASH	PAYMENT	\N	2026-06-03 05:25:52.419	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:25:52.419
c842b7fe2204a9221880eaeb4	org_eis_01	c1050f82373dc48e5eb48c033	\N	UGX	\N	1815000.00	CASH	PAYMENT	\N	2026-06-03 05:27:41.972	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:27:41.972
c2974282017c7a42a5ff8416b	org_eis_01	cffefed26910ff0e12c7dd6f7	\N	UGX	\N	337500.00	CASH	PAYMENT	\N	2026-06-03 05:28:25.722	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:28:25.722
cc2b2e8ac62a67d0b4427b028	org_eis_01	c6dcafa8cb4c307af1aa4a3fa	\N	UGX	\N	255000.00	CASH	PAYMENT	\N	2026-06-03 05:30:43.664	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:30:43.664
cf1111a4eb1dd945dacb0283c	org_eis_01	c708c02b3ec9c9872efb201cd	\N	UGX	\N	132000.00	CASH	PAYMENT	\N	2026-06-03 05:31:25.673	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:31:25.673
c661187c0fe8839c8148f4b32	org_eis_01	cd87bc06415e10049fbdcba3d	\N	UGX	\N	412500.00	CASH	PAYMENT	\N	2026-06-03 05:34:00.995	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:34:00.995
c996be200583b8b80d09a7cc7	org_eis_01	ccdfc7bdd9bb1047a42051d50	\N	UGX	\N	255000.00	CASH	PAYMENT	\N	2026-06-03 05:34:47.161	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:34:47.161
c1badadfd124797721e36bc34	org_eis_01	c42000fefc2ccb69bd92a1661	\N	UGX	\N	35000.00	CASH	PAYMENT	\N	2026-06-03 05:36:22.237	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:36:22.237
cd926c1d6e45ca03f26fedfde	org_eis_01	c4f6d9f4e0a1b3e5913c945ae	\N	UGX	\N	209000.00	CASH	PAYMENT	\N	2026-06-03 05:36:59.959	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:36:59.959
ca030db76959c71ca520c91d7	org_eis_01	cf84a8fc15b1fdbc995537078	\N	UGX	\N	85250.00	CASH	PAYMENT	\N	2026-06-03 05:37:42.797	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:37:42.797
c480680cc598665e67220aead	org_eis_01	cc9d2c589a854b699741e6978	\N	UGX	\N	82500.00	CASH	PAYMENT	\N	2026-06-03 05:38:34.468	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:38:34.468
c33787130114cd657829300b7	org_eis_01	cc3f66c60ffc3fbae7fdf7437	\N	UGX	\N	507500.00	CASH	PAYMENT	\N	2026-06-03 05:39:40.159	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:39:40.159
cc43fd663d78ce4af3681c6b6	org_eis_01	c043110498382325a507be4c9	\N	UGX	\N	97500.00	CASH	PAYMENT	\N	2026-06-03 05:41:32.733	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:41:32.733
c62c0b3daf7d7ad55c3b1f999	org_eis_01	c3038273f42cf8a728864ed6a	\N	UGX	\N	297000.00	CASH	PAYMENT	\N	2026-06-03 05:51:13.348	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 05:51:13.348
c157f7ce968a8d51b9a2979e5	org_eis_01	c6a62cf21b181a2d965eb8a3f	\N	UGX	\N	138000.00	CASH	PAYMENT	\N	2026-06-03 09:41:16.489	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 09:41:16.489
c1509739a81be8a883a0fe808	org_eis_01	cceff0c3fb546685334095c1e	\N	UGX	\N	308000.00	CASH	PAYMENT	\N	2026-06-03 09:42:04.628	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 09:42:04.628
c1544ea29ce03ed6b9a70c5db	org_eis_01	c7d6a4c529472c00cab449320	\N	UGX	\N	192000.00	CASH	PAYMENT	\N	2026-06-03 09:42:57.07	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 09:42:57.07
c48ec8d515c017ca8bd141997	org_eis_01	cf84a8fc15b1fdbc995537078	\N	UGX	\N	54250.00	CASH	PAYMENT	\N	2026-06-03 10:14:38.361	c2fc583a2caf72b9c98439bf1	\N	2026-06-03 10:14:38.361
c91a8b1e892f30583c6b8ce4c	org_eis_01	c9c0a8f976df11d7e4df0ea4e	\N	UGX	\N	624000.00	CASH	PAYMENT	\N	2026-06-05 15:12:29.449	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 15:12:29.449
cd4c7220e33a6f97ebe3a487b	org_eis_01	c46a350155ad5638f2f3f92ef	\N	UGX	\N	279000.00	CASH	PAYMENT	\N	2026-06-05 15:13:39.015	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 15:13:39.015
c0ab0f9c6dfb1dc752cc25879	org_eis_01	cb25f5b6d2772962ea1e6a9c7	\N	UGX	\N	620000.00	CASH	PAYMENT	\N	2026-06-05 16:02:30.662	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 16:02:30.662
c4586fa65f70d4652a8264cce	org_eis_01	c75ac0b792fa65368c7503b25	\N	UGX	\N	511500.00	CASH	PAYMENT	\N	2026-06-05 16:03:41.108	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 16:03:41.108
ce8e465b57c8e75ddb323a5d9	org_eis_01	cf9a8167bf4c41257d209b384	\N	UGX	\N	816000.00	CASH	PAYMENT	\N	2026-06-05 16:04:28.739	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 16:04:28.739
c3e149ebe0156d05343fd22a1	org_eis_01	cc6be95e285d4fd66f77d4126	\N	UGX	\N	97500.00	CASH	PAYMENT	\N	2026-06-05 16:05:02.077	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 16:05:02.077
cb6bfb2df03632130d7efe6cb	org_eis_01	c692bca00772de10da28b4408	\N	UGX	\N	812500.00	CASH	PAYMENT	\N	2026-06-05 16:05:45.508	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 16:05:45.508
c09191108b758a17a5f163b09	org_eis_01	c97c739b4e7cf6303f7ce119b	\N	UGX	\N	240000.00	CASH	PAYMENT	\N	2026-06-05 16:07:43.466	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 16:07:43.466
c8768100e9858ad3651fdff98	org_eis_01	c813aba65595ab72f09c3adf8	\N	UGX	\N	1204000.00	CASH	PAYMENT	\N	2026-06-05 16:08:24.737	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 16:08:24.737
c2cdba80b46f0c2e895a76fee	org_eis_01	c991452b139cda18072b2e163	\N	UGX	\N	306000.00	CASH	PAYMENT	\N	2026-06-05 16:08:59.34	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 16:08:59.34
c77cb954a6e5bcb9aba134642	org_eis_01	c9a168caa69b513c6977b34ff	\N	UGX	\N	480000.00	CASH	PAYMENT	\N	2026-06-05 16:09:31.084	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 16:09:31.084
cfc29d94cd82afbf48f0f1659	org_eis_01	cfca949c8dde5ead741ec6060	\N	UGX	\N	35000.00	CASH	PAYMENT	\N	2026-06-05 16:09:59.673	c2fc583a2caf72b9c98439bf1	\N	2026-06-05 16:09:59.673
c5074b7b2488f64581df20bc4	org_eis_01	ca36089c2683223ded7455d66	\N	UGX	\N	286000.00	CASH	PAYMENT	\N	2026-06-06 13:27:05.507	c2fc583a2caf72b9c98439bf1	\N	2026-06-06 13:27:05.507
c9f6043cc5a5ef113d24839b4	org_eis_01	c809573d5768506d3a6a4ccaf	\N	UGX	\N	344000.00	CASH	PAYMENT	\N	2026-06-08 15:02:14.173	c2fc583a2caf72b9c98439bf1	\N	2026-06-08 15:02:14.173
c2ed1dddd28f264ec4d9831d5	org_eis_01	cf78e0676b839c0cec0ca3666	\N	UGX	\N	742500.00	CASH	PAYMENT	\N	2026-06-09 10:15:11.312	c2fc583a2caf72b9c98439bf1	\N	2026-06-09 10:15:11.312
ca150b164118e98e181bb4dd7	org_eis_01	c361bb4dab9eef1aefc3343f1	\N	UGX	\N	420000.00	CASH	PAYMENT	\N	2026-06-09 13:50:11.02	c2fc583a2caf72b9c98439bf1	\N	2026-06-09 13:50:11.02
c8bdf5e5e159e9c85a7eaaa63	org_eis_01	c137d0864be5f94eeca247014	\N	UGX	\N	652500.00	MOBILE_MONEY	PAYMENT	\N	2026-06-12 15:03:10.275	c5204bfc916eb95e5896b0501	\N	2026-06-12 15:03:10.275
c7dfba3d674eb91a9b70f3b00	org_eis_01	c062d7878b33bb10995cfb951	\N	UGX	\N	232500.00	CASH	PAYMENT	\N	2026-06-13 14:43:57.449	c5204bfc916eb95e5896b0501	\N	2026-06-13 14:43:57.449
cc9f4f1894f79fe63c2a56ec3	org_eis_01	c9efd1952804c3dcdc84651ca	\N	UGX	\N	1140000.00	CASH	PAYMENT	\N	2026-06-17 10:23:24.916	c2fc583a2caf72b9c98439bf1	\N	2026-06-17 10:23:24.916
c09ce6f940dcaf6e3e4b7ac8f	org_eis_01	c9325ebf7726f78b3eec01fa9	\N	UGX	\N	208000.00	MOBILE_MONEY	PAYMENT	\N	2026-06-25 14:53:51.39	c5204bfc916eb95e5896b0501	\N	2026-06-25 14:53:51.39
c6db15892aa14c34c0540367e	org_eis_01	c3e070e11ebaf92cfb1d46f5e	\N	UGX	\N	594000.00	MOBILE_MONEY	PAYMENT	\N	2026-06-25 14:55:33.126	c5204bfc916eb95e5896b0501	\N	2026-06-25 14:55:33.126
c33a1712734f9b293d247484c	org_eis_01	c46ae77a33fc41666fd974347	\N	UGX	\N	87500.00	CASH	PAYMENT	\N	2026-06-27 15:57:00.005	c5204bfc916eb95e5896b0501	\N	2026-06-27 15:57:00.005
c3cbed010ffb46be5714a4823	org_eis_01	cb13d4b7891c2bdc63470ea06	\N	UGX	\N	240000.00	CASH	PAYMENT	\N	2026-07-03 15:06:40.368	c5204bfc916eb95e5896b0501	\N	2026-07-03 15:06:40.368
c5e7713f69618ca27b4f28b34	org_eis_01	cd15144415ed69a961525a2a9	\N	UGX	\N	441000.00	CASH	PAYMENT	\N	2026-07-03 15:26:05.304	c5204bfc916eb95e5896b0501	\N	2026-07-03 15:26:05.304
c2199882ce7d72afaae49e26f	org_eis_01	\N	c9630100baf584734557a6091	UGX	\N	1840000.00	CASH	PAYMENT	\N	2026-07-07 15:27:01.885	c5204bfc916eb95e5896b0501	\N	2026-07-07 15:27:01.885
c4133bea7f0b0d6adcadcef2c	org_eis_01	\N	c9630100baf584734557a6091	UGX	\N	1840000.00	CASH	PAYMENT	\N	2026-07-07 15:27:17.978	c5204bfc916eb95e5896b0501	\N	2026-07-07 15:27:17.978
c495ab7bcaf7ebd20f612f4d3	org_eis_01	\N	c9630100baf584734557a6091	UGX	\N	184000.00	CASH	PAYMENT	\N	2026-07-07 15:27:36.859	c5204bfc916eb95e5896b0501	\N	2026-07-07 15:27:36.859
c3ae5ce19925e836cb752d9a1	org_eis_01	\N	c9630100baf584734557a6091	UGX	\N	230000.00	CASH	PAYMENT	\N	2026-07-07 15:27:55.543	c5204bfc916eb95e5896b0501	\N	2026-07-07 15:27:55.543
c9199d2c6d57b15aa6896f832	org_eis_01	\N	c9630100baf584734557a6091	UGX	\N	28750.00	CASH	PAYMENT	\N	2026-07-07 15:30:54.042	c5204bfc916eb95e5896b0501	\N	2026-07-07 15:30:54.042
c73368ff9d2fd6366eba491f3	org_eis_01	\N	c9630100baf584734557a6091	UGX	\N	46000.00	CASH	PAYMENT	\N	2026-07-07 15:31:08.932	c5204bfc916eb95e5896b0501	\N	2026-07-07 15:31:08.932
cede39199af20a5c84810ec3a	org_eis_01	\N	c9630100baf584734557a6091	UGX	\N	23000.00	CASH	PAYMENT	\N	2026-07-07 15:31:28.632	c5204bfc916eb95e5896b0501	\N	2026-07-07 15:31:28.632
c70269fc7aa9912f1badec96c	org_eis_01	\N	c9630100baf584734557a6091	UGX	\N	23000.00	CASH	PAYMENT	\N	2026-07-07 15:31:41.85	c5204bfc916eb95e5896b0501	\N	2026-07-07 15:31:41.85
cb3f061a0a306d466d5757070	org_eis_01	c26808bbd6dc3850cc0ae0dc7	\N	UGX	\N	632500.00	CASH	PAYMENT	\N	2026-07-08 08:17:02.921	c2fc583a2caf72b9c98439bf1	\N	2026-07-08 08:17:02.921
c103d8ae6a458a46218f5387d	org_eis_01	cb9b9296d088557acfd6c5e3a	\N	UGX	\N	280000.00	CASH	PAYMENT	\N	2026-07-08 08:18:44.141	c2fc583a2caf72b9c98439bf1	\N	2026-07-08 08:18:44.141
c2854b8cb5128c2da868a2347	org_eis_01	c8488c8b2365c017db7a53eb2	\N	UGX	\N	306000.00	CASH	PAYMENT	\N	2026-07-08 08:19:42.881	c2fc583a2caf72b9c98439bf1	\N	2026-07-08 08:19:42.881
c19817c1e9598a4d3bee66821	org_eis_01	c06735e230875284ac833b58b	\N	UGX	\N	90000.00	CASH	PAYMENT	\N	2026-07-08 08:20:10.614	c2fc583a2caf72b9c98439bf1	\N	2026-07-08 08:20:10.614
cd7824423f6da20468df1fa97	org_eis_01	c7880c0a39d5e40200246de71	\N	UGX	\N	286000.00	CASH	PAYMENT	\N	2026-07-08 08:25:14.868	c2fc583a2caf72b9c98439bf1	\N	2026-07-08 08:25:14.868
cfd65507a68063d6673c7e7c8	org_eis_01	c6bda028689ff996e7b6b13e0	\N	UGX	\N	810000.00	CASH	PAYMENT	\N	2026-07-08 10:56:47.728	c5204bfc916eb95e5896b0501	\N	2026-07-08 10:56:47.728
c9b2860cfee1f9350235dff7b	org_eis_01	c797f53feafbd79101fdd63c5	\N	UGX	\N	42500.00	CASH	PAYMENT	\N	2026-07-08 11:04:36.82	c5204bfc916eb95e5896b0501	\N	2026-07-08 11:04:36.82
cc12520e50e1aff0a36654520	org_eis_01	\N	c1fd70547a7eca98efdb81f3e	UGX	\N	36000.00	CASH	PAYMENT	\N	2026-07-09 13:32:18.722	c5204bfc916eb95e5896b0501	\N	2026-07-09 13:32:18.722
c3b438dfcb54a1d088834dac5	org_eis_01	\N	c1fd70547a7eca98efdb81f3e	UGX	\N	6480.00	CASH	PAYMENT	\N	2026-07-09 13:33:58.912	c5204bfc916eb95e5896b0501	\N	2026-07-09 13:33:58.912
c790e6966b9a2de5336d0c1c7	org_eis_01	\N	c3987bab6d910a80d9d79643b	UGX	\N	39825.00	CASH	PAYMENT	\N	2026-07-09 13:38:29.924	c5204bfc916eb95e5896b0501	\N	2026-07-09 13:38:29.924
ca7cf7a2d80e3755de8a979e8	org_eis_01	c2bfaa8712492f502d5cf0065	\N	UGX	\N	126000.00	CASH	PAYMENT	\N	2026-07-15 12:24:40.081	c2fc583a2caf72b9c98439bf1	\N	2026-07-15 12:24:40.081
ca07078f161fd8823ffe43d3f	org_eis_01	cc00896574800e9cdaad5e233	\N	UGX	\N	145000.00	CASH	PAYMENT	\N	2026-07-30 12:57:36.266	c2fc583a2caf72b9c98439bf1	\N	2026-07-30 12:57:36.266
c8b935b9bedc52bb1c45ba0c4	org_eis_01	c85a3db5e19d39c5743999266	\N	UGX	\N	435000.00	CASH	PAYMENT	\N	2026-08-06 11:14:45.924	c5204bfc916eb95e5896b0501	\N	2026-08-06 11:14:45.924
c20e1548245e36a25dad4b054	org_eis_01	cb7b3aa0cf1e66b6c4a0969b1	\N	UGX	\N	225000.00	CASH	PAYMENT	\N	2026-08-06 20:22:09.435	c2fc583a2caf72b9c98439bf1	\N	2026-08-06 20:22:09.436
c065ef446879f704de9d19cb9	org_eis_01	c91830d5e52a6b927c81a9d29	\N	UGX	\N	2382.00	CASH	PAYMENT	\N	2026-08-07 16:40:24.818	c2fc583a2caf72b9c98439bf1	\N	2026-08-07 16:40:24.819
c8bf065ad174a9f3b373a44d5	org_eis_01	c3a28661950d06d41a97c3fb9	\N	UGX	\N	270000.00	CASH	PAYMENT	\N	2026-08-12 13:44:05.544	c2fc583a2caf72b9c98439bf1	\N	2026-08-12 13:44:05.544
cc3b529afbcdefbf1c7331a23	org_eis_01	c086bd648e6183ee6dd62c87a	\N	UGX	\N	638000.00	CASH	PAYMENT	\N	2026-08-12 13:46:25.601	c2fc583a2caf72b9c98439bf1	\N	2026-08-12 13:46:25.601
c4204ac7456fec2ea378ec461	org_eis_01	\N	c9437b08d0fd2e2a4c0e56dad	UGX	\N	4068000.00	CASH	PAYMENT	\N	2026-08-18 18:35:01.05	c5204bfc916eb95e5896b0501	\N	2026-08-18 18:35:01.05
c360790fc049d93f09e82e98e	org_eis_01	\N	cca5b08f2307f31bfcdce8882	UGX	\N	69000.00	CASH	PAYMENT	\N	2026-08-18 18:38:11.287	c5204bfc916eb95e5896b0501	\N	2026-08-18 18:38:11.287
c250c51ac67eb80ac56b30d21	org_eis_01	\N	c813db871a6db919e9e913cab	UGX	\N	124000.00	CASH	PAYMENT	\N	2026-08-18 18:39:18.438	c5204bfc916eb95e5896b0501	\N	2026-08-18 18:39:18.438
c2f817a4f106450f8436309d9	org_eis_01	cde55689721ab251f44a3e880	\N	UGX	\N	110000.00	CASH	PAYMENT	\N	2026-08-18 18:45:38.029	c5204bfc916eb95e5896b0501	\N	2026-08-18 18:45:38.03
cb730cf263c37972dce1b648d	org_eis_01	cc466ad00a03c064327b7bdb1	\N	UGX	\N	499500.00	CASH	PAYMENT	\N	2026-08-18 18:47:11.627	c5204bfc916eb95e5896b0501	\N	2026-08-18 18:47:11.628
cc3b399152c4b4809fbd6895e	org_eis_01	c604ada13a106e5425c657152	\N	UGX	\N	2811.00	CASH	PAYMENT	\N	2026-08-18 18:47:41.241	c5204bfc916eb95e5896b0501	\N	2026-08-18 18:47:41.242
c51e1ca87c93d7102c699e8da	org_eis_01	\N	cb7be23523212569e09d0b546	UGX	\N	11500.00	CASH	PAYMENT	\N	2026-08-21 07:18:33.116	c49534bf360c86136c6c382b0	\N	2026-08-21 07:18:33.116
c1249c3a06431bc764ed7188c	org_eis_01	cbc4033ce46125752ac1b9a1f	\N	UGX	\N	899750.00	CASH	PAYMENT	\N	2026-08-21 07:22:18.676	c2fc583a2caf72b9c98439bf1	\N	2026-08-21 07:22:18.677
c3ebdd6f9bd9c34c176faa594	org_eis_01	ccac42b897a2821fa4d09d821	\N	UGX	\N	39600000.00	CASH	PAYMENT	\N	2026-08-21 07:42:58.159	c2fc583a2caf72b9c98439bf1	\N	2026-08-21 07:42:58.16
c4f57368359426caf8cf5f6f7	org_eis_01	\N	c4c5d0846253f3c678244774e	UGX	\N	136000.00	CASH	PAYMENT	\N	2026-08-21 15:18:12.822	c49534bf360c86136c6c382b0	\N	2026-08-21 15:18:12.822
cab8e3ac967a2298bc1dcaadf	org_eis_01	\N	c010dea923e3c9a6250aef08f	UGX	\N	40000.00	CASH	PAYMENT	\N	2026-08-21 15:21:06.305	c49534bf360c86136c6c382b0	\N	2026-08-21 15:21:06.305
c2a63496ddcee79a4ba44a68b	org_eis_01	\N	ccc898b43d374c16ab4cc720c	UGX	\N	13000.00	CASH	PAYMENT	\N	2026-08-21 15:22:21.229	c49534bf360c86136c6c382b0	\N	2026-08-21 15:22:21.229
ce4edb0424d18dc5f97200b20	org_eis_01	\N	c4d38fa4712f2152ece69070f	UGX	\N	12000.00	CASH	PAYMENT	\N	2026-08-21 15:48:17.511	c49534bf360c86136c6c382b0	\N	2026-08-21 15:48:17.511
c2046ae3fb1f62fbd43c297a1	org_eis_01	\N	c760f98e14105e95a6fbbe084	UGX	\N	160000.00	CASH	PAYMENT	\N	2026-08-22 09:07:05.514	c49534bf360c86136c6c382b0	\N	2026-08-22 09:07:05.514
cf508a436ff11b5f67594373e	org_eis_01	c413cd9c70763802462c042b6	\N	UGX	\N	62000.00	CASH	BALANCE	\N	2026-08-25 15:43:40.088	c2fc583a2caf72b9c98439bf1	\N	2026-08-25 15:43:40.088
c44e533d77f06743284f8b1dd	org_eis_01	cb7be7894cdbcf28cdebfb472	\N	UGX	\N	155000.00	CASH	PAYMENT	\N	2026-08-25 15:47:18.096	c2fc583a2caf72b9c98439bf1	\N	2026-08-25 15:47:18.096
ce835a4b98222bdda3b0e1264	org_eis_01	cd4b393f0e038422e49fe00ca	\N	UGX	\N	165000.00	CASH	PAYMENT	\N	2026-08-25 16:01:56.833	c2fc583a2caf72b9c98439bf1	\N	2026-08-25 16:01:56.833
cc8187408ccee8dcf8ea5186e	org_eis_01	c806f7fa42dd608ecd270087c	\N	UGX	\N	945500.00	CASH	PAYMENT	\N	2026-08-27 13:10:28.925	c2fc583a2caf72b9c98439bf1	\N	2026-08-27 13:10:28.925
c88c96e27ded28ae93c2b7207	org_eis_01	c4c24741a32edc1f65a7a73cb	\N	UGX	\N	320000.00	CASH	BALANCE	\N	2026-08-28 12:09:37.284	c2fc583a2caf72b9c98439bf1	\N	2026-08-28 12:09:37.284
c0d82c9555b967fa6a32fda1f	org_eis_01	c16b77395c7cec9eda64b1508	\N	UGX	\N	450000.00	CASH	PAYMENT	\N	2026-08-28 15:27:18.526	c2fc583a2caf72b9c98439bf1	\N	2026-08-28 15:27:18.526
cb845b03f753f11ee753afb65	org_eis_01	cb5caee08b6a6c1988a7075ed	\N	UGX	\N	82500.00	CASH	PAYMENT	\N	2026-08-28 15:36:30.843	c2fc583a2caf72b9c98439bf1	\N	2026-08-28 15:36:30.843
c223e904d3f12f9bc37de1b27	org_eis_01	c18c53f830e8b74af9f93906d	\N	UGX	\N	2196000.00	CASH	PAYMENT	\N	2026-08-28 17:57:23.07	c2fc583a2caf72b9c98439bf1	\N	2026-08-28 17:57:23.071
cc9b295a21cf08a3470b96edd	org_eis_01	c49592c31f32c812663492f84	\N	UGX	\N	517500.00	CASH	PAYMENT	\N	2026-08-30 07:58:39.908	c2fc583a2caf72b9c98439bf1	\N	2026-08-30 07:58:39.909
c6feb688a63861c0af45b50fd	org_eis_01	c966d6e3f87353470c5dcd08c	\N	UGX	\N	155000.00	CASH	PAYMENT	\N	2026-08-30 08:02:20.928	c2fc583a2caf72b9c98439bf1	\N	2026-08-30 08:02:20.929
c81009321c013ee0184ac29d4	org_eis_01	c905eda1e5829dfd99f7259ba	\N	UGX	\N	60000.00	CASH	PAYMENT	\N	2026-08-30 08:03:59.408	c2fc583a2caf72b9c98439bf1	\N	2026-08-30 08:03:59.409
cfcb27ad31bb127be1c623c41	org_eis_01	\N	ca5731b4ae28c1f58ea8609c1	UGX	\N	43500.00	CASH	PAYMENT	\N	2026-09-05 13:08:39.667	c49534bf360c86136c6c382b0	\N	2026-09-05 13:08:39.667
c8e7b720afb36cd409abd9915	org_eis_01	\N	c220865364f633be0c49421f5	UGX	\N	160000.00	CASH	PAYMENT	\N	2026-09-05 13:09:10.116	c49534bf360c86136c6c382b0	\N	2026-09-05 13:09:10.116
cb467afaec9b6a6d1c4515e12	org_eis_01	\N	cd32c6b3157f0784afddf68eb	UGX	\N	216000.00	CASH	PAYMENT	\N	2026-09-05 13:09:38.502	c49534bf360c86136c6c382b0	\N	2026-09-05 13:09:38.502
c41eb9747e26a19f8e6b4b794	org_eis_01	\N	cc3fc079c797c54a79759b192	UGX	\N	99000.00	CASH	PAYMENT	\N	2026-09-05 13:29:08.893	c49534bf360c86136c6c382b0	\N	2026-09-05 13:29:08.893
cee62fc556ec9ce4bdddaa44b	org_eis_01	\N	cc2c46e6cba127cad700c06a4	UGX	\N	228000.00	CASH	PAYMENT	\N	2026-09-05 13:30:56.168	c49534bf360c86136c6c382b0	\N	2026-09-05 13:30:56.168
cc80aace3e1aff202d21449e5	org_eis_01	\N	c958df340715279e0f7e3a6eb	UGX	\N	15000.00	CASH	PAYMENT	\N	2026-09-05 13:32:05.206	c49534bf360c86136c6c382b0	\N	2026-09-05 13:32:05.206
c287acc1ce35335e500da3557	org_eis_01	\N	c72287fe8c6abda54109d9df0	UGX	\N	31500.00	CASH	PAYMENT	\N	2026-09-05 13:33:39.881	c49534bf360c86136c6c382b0	\N	2026-09-05 13:33:39.881
cf0d109e007a99edc9ca56dff	org_eis_01	\N	c23d6fea433da4bb3d64b4ced	UGX	\N	55000.00	CASH	PAYMENT	\N	2026-09-05 13:35:49.346	c49534bf360c86136c6c382b0	\N	2026-09-05 13:35:49.346
ca67dd3e72116170798c652d2	org_eis_01	\N	cbee9de43acc2282e95f38da7	UGX	\N	60000.00	CASH	PAYMENT	\N	2026-09-05 13:37:53.029	c49534bf360c86136c6c382b0	\N	2026-09-05 13:37:53.029
c99aa432e11ca9c80f8f8ae5e	org_eis_01	\N	c44183abd6108dc59073dc384	UGX	\N	58000.00	CASH	PAYMENT	\N	2026-09-05 13:38:52.613	c49534bf360c86136c6c382b0	\N	2026-09-05 13:38:52.613
cfa0178ade4bf5e9233366734	org_eis_01	\N	c9119d5169d3e75befb3aa1a6	UGX	\N	12000.00	CASH	PAYMENT	\N	2026-09-05 13:40:30.098	c49534bf360c86136c6c382b0	\N	2026-09-05 13:40:30.098
c266dace7a27e9eedcfa98c44	org_eis_01	\N	c378d11d985b9ca2917f7529a	UGX	\N	35000.00	CASH	PAYMENT	\N	2026-09-07 09:00:14.599	c49534bf360c86136c6c382b0	\N	2026-09-07 09:00:14.599
cc146e80ec2eed45733b65674	org_eis_01	\N	c3c49212ec05000e344a20315	UGX	\N	27000.00	CASH	PAYMENT	\N	2026-09-07 09:01:07.985	c49534bf360c86136c6c382b0	\N	2026-09-07 09:01:07.985
c7e3d68ca6c4069d3562bb345	org_eis_01	c2f507f965c58dc356931a662	\N	UGX	\N	225000.00	CASH	PAYMENT	\N	2026-09-07 12:16:56.433	c2fc583a2caf72b9c98439bf1	\N	2026-09-07 12:16:56.433
c2da57a97aca5d5b809be341a	org_eis_01	c0d912c86b560436a7507d69a	\N	UGX	\N	174000.00	CASH	PAYMENT	\N	2026-09-07 12:21:36.096	c2fc583a2caf72b9c98439bf1	\N	2026-09-07 12:21:36.096
cb0d4c891d46314236269952a	org_eis_01	c5875dc2ad33065f7f60683ac	\N	UGX	\N	3040000.00	CASH	PAYMENT	\N	2026-09-08 10:17:39.714	c2fc583a2caf72b9c98439bf1	\N	2026-09-08 10:17:39.715
\.


--
-- Data for Name: PaymentAllocation; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PaymentAllocation" (id, "orgId", "paymentId", "targetType", "targetId", amount, "allocatedAt", note) FROM stdin;
\.


--
-- Data for Name: PaymentReminderSettings; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PaymentReminderSettings" (id, "orgId", enabled, "dryRun", "paymentTermsDays", "manualReviewAbove", "statementForMultiInvoice", "quietHourStart", "quietHourEnd", "createdAt", "updatedAt") FROM stdin;
prs_care_01	org_eis_01	t	f	30	2000000.00	t	8	20	2026-08-28 12:44:22	2026-08-28 13:39:44.039
\.


--
-- Data for Name: Photo; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Photo" (id, "jobId", url, label, "orgId", visibility, "storageKey", "mimeType", "uploadedById", "uploadedAt") FROM stdin;
c3ce47d514160d94690762e99	c1e7c748bb76ad8fe1e425b91	https://files.example.test/jobs/example-1.jpg	during	org_eis_01	CLIENT	jobs/example-1.jpg	image/jpeg	c2fc583a2caf72b9c98439bf1	2026-08-18 14:12:00.208
\.


--
-- Data for Name: PlatformSetting; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PlatformSetting" (key, value, "updatedAt") FROM stdin;
\.


--
-- Data for Name: PortalSession; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PortalSession" (id, token, "portalUserId", "expiresAt", "ipAddress", "userAgent", "createdAt") FROM stdin;
\.


--
-- Data for Name: PortalUser; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PortalUser" (id, "orgId", "clientId", name, email, phone, department, "position", role, "passwordHash", "isActive", "mustChangePassword", "lastLoginAt", "createdById", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: PortalUserClient; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PortalUserClient" (id, "portalUserId", "clientId", "orgId", "createdAt") FROM stdin;
\.


--
-- Data for Name: PosSession; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PosSession" (id, "orgId", "branchId", "operatorId", status, "openingFloat", "closingCash", "cashTotal", "cardTotal", "mobileTotal", "totalSales", "salesCount", "actualClosingBalance", "openedAt", "closedAt", notes) FROM stdin;
\.


--
-- Data for Name: PurchaseOrder; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PurchaseOrder" (id, "orgId", "supplierId", status, currency, "exchangeRateToBase", reference, "orderedAt", "expectedAt", "receivedAt", notes, "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: PurchaseOrderItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PurchaseOrderItem" (id, "poId", "partId", description, "qtyOrdered", "qtyReceived", "unitCost", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: PurchaseRequest; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PurchaseRequest" (id, "orgId", "requestNumber", status, priority, "supplierId", "neededBy", reason, notes, "requestedById", "reviewedById", "reviewedAt", "reviewNote", "convertedPoId", "convertedAt", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: PurchaseRequestItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."PurchaseRequestItem" (id, "requestId", "partId", description, quantity, "estimatedUnitCost", "createdAt") FROM stdin;
\.


--
-- Data for Name: QualityCheck; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."QualityCheck" (id, "orgId", "jobId", "checkedById", status, "checklistJson", notes, "checkedAt", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Quotation; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Quotation" (id, "orgId", "quoteNumber", status, currency, "exchangeRateToBase", "leadId", "clientId", "jobId", subtotal, "discountAmount", "vatAmount", "taxLabel", "taxRate", "totalAmount", notes, "issueDate", "validUntil", "sentAt", "acceptedAt", "rejectedAt", "createdById", "approvedById", "convertedToInvoiceId", "createdAt", "updatedAt") FROM stdin;
ceb0fb4fedf38e57886dd5146	org_eis_01	QT-2026-0001	ACCEPTED	UGX	\N	c1da6e40a28267f7ac2f8986a	\N	\N	17220000.00	0.00	0.00	\N	\N	17220000.00	\N	\N	2026-06-02 00:00:00	2026-06-01 14:07:43.194	2026-06-01 14:08:39.261	\N	c2fc583a2caf72b9c98439bf1	c2fc583a2caf72b9c98439bf1	\N	2026-06-01 14:06:46.797	2026-06-01 14:08:39.263
cf06a16ad3d0e814df1fac00e	org_eis_01	QT-2026-0002	DRAFT	UGX	\N	\N	c64ba0c0fffbdd68ac154d021	\N	39600000.00	0.00	0.00	\N	\N	39600000.00	Lead time: one week from the order.	2026-06-16 00:00:00	2026-07-15 00:00:00	\N	\N	\N	c5204bfc916eb95e5896b0501	\N	ccac42b897a2821fa4d09d821	2026-06-22 09:26:04.635	2026-08-21 07:38:14.758
c22db0e94b4d586ccd2b6bdbe	org_eis_01	QT-2026-0003	DRAFT	UGX	\N	\N	ce433885a78a8a19de05e4617	\N	15295000.00	0.00	0.00	\N	\N	15295000.00	Lead time: one week from the order.	2026-06-16 00:00:00	2026-07-16 00:00:00	\N	\N	\N	c5204bfc916eb95e5896b0501	\N	c568bdcee50edbdf64c3529eb	2026-06-22 09:33:56.775	2026-08-21 07:24:10.6
c84967ef1db36fd3842ddc1f2	org_eis_01	QT-2026-0004	DRAFT	UGX	\N	\N	c32850455726f942ed11c97f7	\N	10800000.00	0.00	0.00	\N	\N	10800000.00	\N	\N	2026-07-24 00:00:00	\N	\N	\N	c5204bfc916eb95e5896b0501	\N	\N	2026-06-24 09:31:28.387	2026-06-24 09:31:28.387
c3650cb3fb2573dc972740645	org_eis_01	QT-2026-0005	DRAFT	UGX	\N	\N	c32850455726f942ed11c97f7	\N	11000000.00	0.00	0.00	\N	\N	11000000.00	\N	\N	2026-07-25 00:00:00	\N	\N	\N	c5204bfc916eb95e5896b0501	\N	\N	2026-06-25 14:43:56.137	2026-06-25 14:43:56.137
c77318017099d9b74b301bc94	org_eis_01	QT-2026-0006	DRAFT	UGX	\N	\N	cba0c415381c45432cbfe5cac	\N	8250000.00	0.00	1485000.00	VAT	18.000000	9735000.00	\N	\N	2026-07-07 00:00:00	\N	\N	\N	c5204bfc916eb95e5896b0501	\N	\N	2026-07-07 08:00:22.345	2026-07-07 08:00:22.345
c40a9e0784d50c375f75dc9b7	org_eis_01	QT-2026-0007	DRAFT	UGX	\N	\N	c4c71d8f46c1b2ad2cc00a779	\N	646000.00	0.00	0.00	\N	\N	646000.00	\N	\N	\N	\N	\N	\N	c5204bfc916eb95e5896b0501	\N	\N	2026-07-21 08:44:43.402	2026-07-23 09:15:41.55
c216fd9519418e6c32c24cc7d	org_eis_01	EIS/QT/2026/0008	ACCEPTED	UGX	\N	\N	cfd9685d4206a5379aa621286	\N	1710000.00	0.00	307800.00	VAT	18.000000	2017800.00	\N	2026-08-19 00:00:00	\N	2026-08-19 16:28:41.209	2026-08-19 16:28:50.695	\N	c2fc583a2caf72b9c98439bf1	c2fc583a2caf72b9c98439bf1	\N	2026-08-19 16:28:29.856	2026-08-19 16:28:50.696
cb68e23146f86fa5b66619955	org_eis_01	EIS/QT/2026/0009	DRAFT	UGX	\N	\N	ccc6f3c1cdabc3dd1db2ac7d4	\N	2196000.00	0.00	395280.00	VAT	18.000000	2591280.00	\N	2026-08-25 00:00:00	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	\N	c18c53f830e8b74af9f93906d	2026-08-25 11:35:09.608	2026-08-28 10:07:38.069
cd1dd1c3a7907e6c4f7ac68eb	org_eis_01	EIS/QT/2026/0010	DRAFT	UGX	\N	\N	cc0016a2c8bb53ae59234352e	\N	28050000.00	0.00	5049000.00	VAT	18.000000	33099000.00	Lead time: one week from the order.	2026-08-27 00:00:00	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	\N	\N	2026-08-27 15:17:33.293	2026-08-28 11:15:07.175
cb1e517204f4a9c28f66cee09	org_eis_01	EIS/QT/2026/0011	DRAFT	UGX	\N	\N	ccc6f3c1cdabc3dd1db2ac7d4	\N	0.00	0.00	0.00	VAT	18.000000	0.00	\N	2026-08-27 00:00:00	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	\N	\N	2026-08-27 21:08:20.008	2026-08-27 21:16:34.866
cbd2f60c3c8d2d7f21ad020f8	org_eis_01	EIS/QT/2026/0012	DRAFT	UGX	\N	\N	ccc6f3c1cdabc3dd1db2ac7d4	\N	6210000.00	0.00	1117800.00	VAT	18.000000	7327800.00	\N	2026-08-27 00:00:00	\N	\N	\N	\N	c2fc583a2caf72b9c98439bf1	\N	\N	2026-08-27 21:14:29.405	2026-08-27 21:14:29.405
c852630577e76a6952da35e3c	org_eis_01	EIS/QT/2026/0013	ACCEPTED	UGX	\N	\N	c32850455726f942ed11c97f7	\N	7500000.00	0.00	0.00	\N	\N	7500000.00	\N	2026-08-28 00:00:00	\N	2026-08-28 11:27:27.99	2026-08-28 11:27:47.266	\N	c2fc583a2caf72b9c98439bf1	c2fc583a2caf72b9c98439bf1	\N	2026-08-28 11:27:16.415	2026-08-28 11:27:47.266
\.


--
-- Data for Name: QuotationItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."QuotationItem" (id, "quotationId", "partId", description, quantity, "unitPrice", discount, "lineTotal", "createdAt") FROM stdin;
cb98914e884c078ab5c34f92a	ceb0fb4fedf38e57886dd5146	\N	Phone battery	1	7910000.00	0.00	7910000.00	2026-06-01 14:06:46.797
c99e795d7d8624304d0c568b1	ceb0fb4fedf38e57886dd5146	\N	Phone battery	1	9310000.00	0.00	9310000.00	2026-06-01 14:06:46.797
c9796169d6a178f4f00e78b9e	c22db0e94b4d586ccd2b6bdbe	\N	USB keyboard	10	1495000.00	0.00	14950000.00	2026-06-22 09:33:56.775
ceb975f465150e48ef54a5217	c22db0e94b4d586ccd2b6bdbe	\N	Laptop charger 65W Type-C	1	345000.00	0.00	345000.00	2026-06-22 09:33:56.775
cffaddb9bb0d188b875c34a06	c3650cb3fb2573dc972740645	\N	Laptop keyboard UK	1	1320000.00	0.00	1320000.00	2026-06-25 14:43:56.137
ce80ef23cefb294407cf2d1da	c3650cb3fb2573dc972740645	\N	Hard drive 1TB	1	880000.00	0.00	880000.00	2026-06-25 14:43:56.137
cd2b80d98760ebe52935eff1f	c77318017099d9b74b301bc94	\N	Power cable	1	8250000.00	0.00	8250000.00	2026-07-07 08:00:22.345
c3ef33cd1cedf9233909083d3	c40a9e0784d50c375f75dc9b7	\N	Laptop bag 15 inch	1	646000.00	0.00	646000.00	2026-07-21 08:49:24.995
c86f2bfc1816d0c3da9044aa1	c216fd9519418e6c32c24cc7d	\N	Hard drive 1TB	1	1710000.00	0.00	1710000.00	2026-08-19 16:28:29.856
c62dd7468d2ed69b66a97570d	cf06a16ad3d0e814df1fac00e	\N	Laptop keyboard UK	10	3960000.00	0.00	39600000.00	2026-08-21 07:37:24.63
c7365ee4e238a295a9217d696	cb68e23146f86fa5b66619955	\N	Laptop sleeve 13 inch	2	1098000.00	0.00	2196000.00	2026-08-25 11:35:09.608
ca371e2e4df1ee83fd11e2162	cd1dd1c3a7907e6c4f7ac68eb	c57e7312554a9073f669acc0b	Memory 16GB DDR4 (C)	1	21450000.00	0.00	21450000.00	2026-08-27 15:17:33.293
cf4dff134f39df29f904f97ed	cd1dd1c3a7907e6c4f7ac68eb	c7bb30167a75648cb992d4bae	SSD 256GB (C)	1	6600000.00	0.00	6600000.00	2026-08-27 15:17:33.293
ccf4a729f7c9fe897d17c1d6c	cbd2f60c3c8d2d7f21ad020f8	c007fb69406c35e6067b81299	Hard drive 1TB (C)	2	3105000.00	0.00	6210000.00	2026-08-27 21:14:29.405
c988f97b0d7fb3c4ab1faee16	c84967ef1db36fd3842ddc1f2	\N	Power cable	1	10800000.00	0.00	10800000.00	2026-06-24 09:31:28.387
c1179d2c6f11dd32167f3c8ae	c3650cb3fb2573dc972740645	\N	Refurbished laptop i7 16/512	1	8800000.00	0.00	8800000.00	2026-06-25 14:43:56.137
c4f9cc7d848763cdba2ac2c20	c852630577e76a6952da35e3c	\N	USB hub 7 in 1	1	7500000.00	0.00	7500000.00	2026-08-28 11:27:16.415
\.


--
-- Data for Name: RateLimit; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."RateLimit" (key, count, "resetAt") FROM stdin;
\.


--
-- Data for Name: Receipt; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Receipt" (id, "orgId", "receiptNumber", "paymentId", "saleId", "invoiceId", "branchId", "clientId", amount, currency, "exchangeRateToBase", "issuedAt", "issuedById", "voidedAt", "voidReason") FROM stdin;
c7e9bda98c77a3fde096db2a9	org_eis_01	RCT-2026-0001	ca150b164118e98e181bb4dd7	\N	c361bb4dab9eef1aefc3343f1	\N	c1e21778cb63fc1759fcfe53c	420000.00	UGX	\N	2026-06-09 13:50:12.024	c2fc583a2caf72b9c98439bf1	\N	\N
c5cf6d8b51a0f51453a72d474	org_eis_01	EIS/RCT/2026/0002	c8b935b9bedc52bb1c45ba0c4	\N	c85a3db5e19d39c5743999266	\N	\N	435000.00	UGX	\N	2026-08-06 11:14:46.395	c5204bfc916eb95e5896b0501	\N	\N
c3077b95e238d5f6dd02c86ca	org_eis_01	EIS/RCT/2026/0003	c20e1548245e36a25dad4b054	\N	cb7b3aa0cf1e66b6c4a0969b1	\N	\N	225000.00	UGX	\N	2026-08-06 20:22:09.737	c2fc583a2caf72b9c98439bf1	\N	\N
cef6c9c7752dbf07caf3bf116	org_eis_01	EIS/RCT/2026/0004	c065ef446879f704de9d19cb9	\N	c91830d5e52a6b927c81a9d29	\N	\N	2382.00	UGX	\N	2026-08-07 16:40:25.09	c2fc583a2caf72b9c98439bf1	\N	\N
c0a73dc07802a052a99b6c76b	org_eis_01	EIS/RCT/2026/0005	c8bf065ad174a9f3b373a44d5	\N	c3a28661950d06d41a97c3fb9	\N	cc0ab3a212ce59b589a87e0a3	270000.00	UGX	\N	2026-08-12 13:44:05.787	c2fc583a2caf72b9c98439bf1	\N	\N
c25cd26d0931775730f131dba	org_eis_01	EIS/RCT/2026/0006	cc3b529afbcdefbf1c7331a23	\N	c086bd648e6183ee6dd62c87a	\N	ce5df2a3f87857fbf41ccd8d9	638000.00	UGX	\N	2026-08-12 13:46:25.849	c2fc583a2caf72b9c98439bf1	\N	\N
c90b67622fb23a239d0b595b2	org_eis_01	EIS/RCT/2026/0007	c4204ac7456fec2ea378ec461	c9437b08d0fd2e2a4c0e56dad	\N	\N	\N	4068000.00	UGX	\N	2026-08-18 18:35:01.417	c5204bfc916eb95e5896b0501	\N	\N
ca4b800045a4e4f606128d014	org_eis_01	EIS/RCT/2026/0008	c360790fc049d93f09e82e98e	cca5b08f2307f31bfcdce8882	\N	\N	\N	69000.00	UGX	\N	2026-08-18 18:38:11.634	c5204bfc916eb95e5896b0501	\N	\N
c371d1f524b76231b7a2b33d1	org_eis_01	EIS/RCT/2026/0009	c250c51ac67eb80ac56b30d21	c813db871a6db919e9e913cab	\N	\N	\N	124000.00	UGX	\N	2026-08-18 18:39:18.755	c5204bfc916eb95e5896b0501	\N	\N
cbb00523ce11a6d213d252401	org_eis_01	EIS/RCT/2026/0010	c2f817a4f106450f8436309d9	\N	cde55689721ab251f44a3e880	\N	\N	110000.00	UGX	\N	2026-08-18 18:45:38.415	c5204bfc916eb95e5896b0501	\N	\N
cefcc5436c3efe04ec9b585b4	org_eis_01	EIS/RCT/2026/0011	cb730cf263c37972dce1b648d	\N	cc466ad00a03c064327b7bdb1	\N	\N	499500.00	UGX	\N	2026-08-18 18:47:11.992	c5204bfc916eb95e5896b0501	\N	\N
c2a8837337384707805379f85	org_eis_01	EIS/RCT/2026/0012	cc3b399152c4b4809fbd6895e	\N	c604ada13a106e5425c657152	\N	\N	2811.00	UGX	\N	2026-08-18 18:47:41.541	c5204bfc916eb95e5896b0501	\N	\N
c25f131724fd0ec1cce9eb9ef	org_eis_01	EIS/RCT/2026/0013	c51e1ca87c93d7102c699e8da	cb7be23523212569e09d0b546	\N	\N	\N	11500.00	UGX	\N	2026-08-21 07:18:33.511	c49534bf360c86136c6c382b0	\N	\N
ce62110259b56dd32d1f59938	org_eis_01	EIS/RCT/2026/0014	c1249c3a06431bc764ed7188c	\N	cbc4033ce46125752ac1b9a1f	\N	\N	899750.00	UGX	\N	2026-08-21 07:22:19.046	c2fc583a2caf72b9c98439bf1	\N	\N
cd1005f85048da23d2cca0042	org_eis_01	EIS/RCT/2026/0015	c3ebdd6f9bd9c34c176faa594	\N	ccac42b897a2821fa4d09d821	\N	\N	39600000.00	UGX	\N	2026-08-21 07:42:58.618	c2fc583a2caf72b9c98439bf1	\N	\N
c77a26841a59e5d3b513f356b	org_eis_01	EIS/RCT/2026/0016	c4f57368359426caf8cf5f6f7	c4c5d0846253f3c678244774e	\N	\N	\N	136000.00	UGX	\N	2026-08-21 15:18:13.198	c49534bf360c86136c6c382b0	\N	\N
c71396cc567dfeddf1bde0a7a	org_eis_01	EIS/RCT/2026/0017	cab8e3ac967a2298bc1dcaadf	c010dea923e3c9a6250aef08f	\N	\N	\N	40000.00	UGX	\N	2026-08-21 15:21:06.709	c49534bf360c86136c6c382b0	\N	\N
c18fe09ba1e73ab60e6501882	org_eis_01	EIS/RCT/2026/0018	c2a63496ddcee79a4ba44a68b	ccc898b43d374c16ab4cc720c	\N	\N	\N	13000.00	UGX	\N	2026-08-21 15:22:21.648	c49534bf360c86136c6c382b0	\N	\N
c133a47f133e65d36fa653d0f	org_eis_01	EIS/RCT/2026/0019	ce4edb0424d18dc5f97200b20	c4d38fa4712f2152ece69070f	\N	\N	\N	12000.00	UGX	\N	2026-08-21 15:48:17.918	c49534bf360c86136c6c382b0	\N	\N
ce4f27e7ef51dbd1ddb1abba3	org_eis_01	EIS/RCT/2026/0020	c2046ae3fb1f62fbd43c297a1	c760f98e14105e95a6fbbe084	\N	\N	\N	160000.00	UGX	\N	2026-08-22 09:07:05.924	c49534bf360c86136c6c382b0	\N	\N
c39c1f02358ba273f99379041	org_eis_01	EIS/RCT/2026/0021	cf508a436ff11b5f67594373e	\N	c413cd9c70763802462c042b6	\N	c1338003d0e8745df6354f5c2	62000.00	UGX	\N	2026-08-25 15:43:40.504	c2fc583a2caf72b9c98439bf1	\N	\N
cb02715d61db3551e9ee7a689	org_eis_01	EIS/RCT/2026/0022	c44e533d77f06743284f8b1dd	\N	cb7be7894cdbcf28cdebfb472	\N	c72dcb9e9502612b58e4c4590	155000.00	UGX	\N	2026-08-25 15:47:18.426	c2fc583a2caf72b9c98439bf1	\N	\N
c0563d1a85e1e1abbfe4d7bdf	org_eis_01	EIS/RCT/2026/0023	ce835a4b98222bdda3b0e1264	\N	cd4b393f0e038422e49fe00ca	\N	cab0ab3b30aebe10468233636	165000.00	UGX	\N	2026-08-25 16:01:57.27	c2fc583a2caf72b9c98439bf1	\N	\N
ced4aa4f35881d00fa42fc34e	org_eis_01	EIS/RCT/2026/0024	cc8187408ccee8dcf8ea5186e	\N	c806f7fa42dd608ecd270087c	\N	ce241b88b6f2412c386929b4c	945500.00	UGX	\N	2026-08-27 13:10:29.286	c2fc583a2caf72b9c98439bf1	\N	\N
cb4158dbbd1be09b249435597	org_eis_01	EIS/RCT/2026/0025	c88c96e27ded28ae93c2b7207	\N	c4c24741a32edc1f65a7a73cb	\N	ceff9a55f2192a3e2e1955d15	320000.00	UGX	\N	2026-08-28 12:09:37.625	c2fc583a2caf72b9c98439bf1	\N	\N
c25faab6f9c6f8cba0996fae4	org_eis_01	EIS/RCT/2026/0026	c0d82c9555b967fa6a32fda1f	\N	c16b77395c7cec9eda64b1508	\N	c570aeafd4bfd51d245a55d96	450000.00	UGX	\N	2026-08-28 15:27:18.879	c2fc583a2caf72b9c98439bf1	\N	\N
c0b3d7063871e4ab0175605c6	org_eis_01	EIS/RCT/2026/0027	cb845b03f753f11ee753afb65	\N	cb5caee08b6a6c1988a7075ed	\N	c570aeafd4bfd51d245a55d96	82500.00	UGX	\N	2026-08-28 15:36:31.209	c2fc583a2caf72b9c98439bf1	\N	\N
c8499a685d970b84eeaf77700	org_eis_01	EIS/RCT/2026/0028	c223e904d3f12f9bc37de1b27	\N	c18c53f830e8b74af9f93906d	\N	\N	2196000.00	UGX	\N	2026-08-28 17:57:23.527	c2fc583a2caf72b9c98439bf1	\N	\N
c5058d2eabb3d1e3bf0343776	org_eis_01	EIS/RCT/2026/0029	\N	\N	c0746dc7a0caf3ad2b647f8b9	\N	\N	292500.00	UGX	\N	2026-08-30 07:18:50.604	c2fc583a2caf72b9c98439bf1	2026-08-30 07:57:49.55	Payment deleted
cb914622b1f16e314dca8f339	org_eis_01	EIS/RCT/2026/0030	\N	\N	c49592c31f32c812663492f84	\N	\N	517500.00	UGX	\N	2026-08-30 07:20:24.099	c2fc583a2caf72b9c98439bf1	2026-08-30 07:56:16.945	Payment deleted
c2cf8300e1d4c6b43c8ab0b54	org_eis_01	EIS/RCT/2026/0031	cc9b295a21cf08a3470b96edd	\N	c49592c31f32c812663492f84	\N	\N	517500.00	UGX	\N	2026-08-30 07:58:40.374	c2fc583a2caf72b9c98439bf1	\N	\N
c359728792e161f7bc394c239	org_eis_01	EIS/RCT/2026/0032	c6feb688a63861c0af45b50fd	\N	c966d6e3f87353470c5dcd08c	\N	\N	155000.00	UGX	\N	2026-08-30 08:02:21.314	c2fc583a2caf72b9c98439bf1	\N	\N
c8eddcfc9515d342451eb243d	org_eis_01	EIS/RCT/2026/0033	c81009321c013ee0184ac29d4	\N	c905eda1e5829dfd99f7259ba	\N	\N	60000.00	UGX	\N	2026-08-30 08:03:59.817	c2fc583a2caf72b9c98439bf1	\N	\N
c92605b6e454a8b6c57c597f7	org_eis_01	EIS/RCT/2026/0034	cfcb27ad31bb127be1c623c41	ca5731b4ae28c1f58ea8609c1	\N	\N	\N	43500.00	UGX	\N	2026-09-05 13:08:40.093	c49534bf360c86136c6c382b0	\N	\N
cf66ef9d2079e8f0daf8d2960	org_eis_01	EIS/RCT/2026/0035	c8e7b720afb36cd409abd9915	c220865364f633be0c49421f5	\N	\N	\N	160000.00	UGX	\N	2026-09-05 13:09:10.524	c49534bf360c86136c6c382b0	\N	\N
cc033c9d4a6fb75c86c6ce2ed	org_eis_01	EIS/RCT/2026/0036	cb467afaec9b6a6d1c4515e12	cd32c6b3157f0784afddf68eb	\N	\N	\N	216000.00	UGX	\N	2026-09-05 13:09:38.929	c49534bf360c86136c6c382b0	\N	\N
cb4f0b8bab661d0dcda5f53fe	org_eis_01	EIS/RCT/2026/0037	c41eb9747e26a19f8e6b4b794	cc3fc079c797c54a79759b192	\N	\N	\N	99000.00	UGX	\N	2026-09-05 13:29:09.265	c49534bf360c86136c6c382b0	\N	\N
c59e9d3571f328a972d4485c3	org_eis_01	EIS/RCT/2026/0038	cee62fc556ec9ce4bdddaa44b	cc2c46e6cba127cad700c06a4	\N	\N	\N	228000.00	UGX	\N	2026-09-05 13:30:56.583	c49534bf360c86136c6c382b0	\N	\N
c40f88d572f47902060637f55	org_eis_01	EIS/RCT/2026/0039	cc80aace3e1aff202d21449e5	c958df340715279e0f7e3a6eb	\N	\N	\N	15000.00	UGX	\N	2026-09-05 13:32:05.604	c49534bf360c86136c6c382b0	\N	\N
c6b4336dfdebc3f29ab9e178f	org_eis_01	EIS/RCT/2026/0040	c287acc1ce35335e500da3557	c72287fe8c6abda54109d9df0	\N	\N	\N	31500.00	UGX	\N	2026-09-05 13:33:40.258	c49534bf360c86136c6c382b0	\N	\N
c9160186774fe4acf7f730543	org_eis_01	EIS/RCT/2026/0041	cf0d109e007a99edc9ca56dff	c23d6fea433da4bb3d64b4ced	\N	\N	\N	55000.00	UGX	\N	2026-09-05 13:35:49.719	c49534bf360c86136c6c382b0	\N	\N
cffaa25465ac45c2cccd01ffa	org_eis_01	EIS/RCT/2026/0042	ca67dd3e72116170798c652d2	cbee9de43acc2282e95f38da7	\N	\N	\N	60000.00	UGX	\N	2026-09-05 13:37:53.572	c49534bf360c86136c6c382b0	\N	\N
c18dab43e4469f3d6baef19f6	org_eis_01	EIS/RCT/2026/0043	c99aa432e11ca9c80f8f8ae5e	c44183abd6108dc59073dc384	\N	\N	\N	58000.00	UGX	\N	2026-09-05 13:38:53.016	c49534bf360c86136c6c382b0	\N	\N
c81c49bf49ecaf74ba0915f42	org_eis_01	EIS/RCT/2026/0044	cfa0178ade4bf5e9233366734	c9119d5169d3e75befb3aa1a6	\N	\N	\N	12000.00	UGX	\N	2026-09-05 13:40:30.498	c49534bf360c86136c6c382b0	\N	\N
c391e1f4b837b99bdb0b48640	org_eis_01	EIS/RCT/2026/0045	c266dace7a27e9eedcfa98c44	c378d11d985b9ca2917f7529a	\N	\N	\N	35000.00	UGX	\N	2026-09-07 09:00:15.111	c49534bf360c86136c6c382b0	\N	\N
c6fdfd2123791427587de13d4	org_eis_01	EIS/RCT/2026/0046	cc146e80ec2eed45733b65674	c3c49212ec05000e344a20315	\N	\N	\N	27000.00	UGX	\N	2026-09-07 09:01:08.291	c49534bf360c86136c6c382b0	\N	\N
c6b8eb7f43a015680066b7b87	org_eis_01	EIS/RCT/2026/0047	c7e3d68ca6c4069d3562bb345	\N	c2f507f965c58dc356931a662	\N	c2530da55633b84c7b190d65c	225000.00	UGX	\N	2026-09-07 12:16:56.86	c2fc583a2caf72b9c98439bf1	\N	\N
cced60d8844ab30123f5c74a5	org_eis_01	EIS/RCT/2026/0048	c2da57a97aca5d5b809be341a	\N	c0d912c86b560436a7507d69a	\N	cfd9685d4206a5379aa621286	174000.00	UGX	\N	2026-09-07 12:21:36.417	c2fc583a2caf72b9c98439bf1	\N	\N
ce984e5dfb0b662cc445ebb8c	org_eis_01	EIS/RCT/2026/0049	cb0d4c891d46314236269952a	\N	c5875dc2ad33065f7f60683ac	\N	\N	3040000.00	UGX	\N	2026-09-08 10:17:40.087	c2fc583a2caf72b9c98439bf1	\N	\N
\.


--
-- Data for Name: RecurringExpense; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."RecurringExpense" (id, "orgId", description, category, amount, currency, "supplierId", frequency, "nextDueAt", "lastIssuedAt", "isActive", "autoIssue", notes, "createdById", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: RecurringInvoice; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."RecurringInvoice" (id, "orgId", "clientId", subject, "invoiceType", frequency, "nextDueAt", "lastIssuedAt", currency, "exchangeRateToBase", notes, "isActive", "autoIssue", "createdById", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: RecurringInvoiceItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."RecurringInvoiceItem" (id, "recurringInvoiceId", description, quantity, "unitPrice", "discountAmount", "lineTotal") FROM stdin;
\.


--
-- Data for Name: Refund; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Refund" (id, "orgId", "saleId", "invoiceId", "creditNoteId", currency, "exchangeRateToBase", amount, method, reference, "refundedAt", "createdById", note, "createdAt") FROM stdin;
\.


--
-- Data for Name: ReorderRule; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ReorderRule" (id, "orgId", "partId", "locationId", "minQty", "targetQty", "preferredSupplierId", "isActive", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: RepairMessage; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."RepairMessage" (id, "orgId", "jobId", "clientId", "authorType", "authorId", "authorName", body, "createdAt") FROM stdin;
\.


--
-- Data for Name: RepairRequest; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."RepairRequest" (id, "requestNumber", "requestStatus", "handoverStatus", "orgId", "customerName", phone, email, "preferredContactMethod", "deviceType", brand, model, "serialNumber", "problemDescription", "handoverMethod", "preferredDropoffDate", "preferredDropoffTime", "dropoffNotes", "deliveryPersonName", "deliveryPersonPhone", "deliveryCompany", "dispatchDate", "expectedArrivalTime", "deliveryTrackingReference", "deliveryFeeResponsibility", "deliveryNotes", "pickupAddress", "pickupLandmark", "preferredPickupDate", "preferredPickupTime", "alternateContactPerson", "alternateContactPhone", "pickupNotes", "linkedJobId", "clientId", "submittedByPortalUserId", "submissionIp", "createdAt", "updatedAt") FROM stdin;
cbceff4982c6f2dd4807261ae	REQ-2026-0009	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 602FCA	+256700000152	request-1@example.test	WHATSAPP	MAC	Apple	MacBook Air 13 2019	\N	Cracked screen, touch still works	SELF_DROPOFF	2026-04-13	08:00-10:00	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c0076e57fce1c1491a94497a1	\N	\N	192.0.2.2	2026-04-13 04:20:45.38	2026-04-25 18:36:43.121
c814ac2317d270a063f50aa34	REQ-2026-0001	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 28F6D5	+256700000153	request-2@example.test	WHATSAPP	WINDOWS_PC	Dell	Latitude 5420	\N	Not charging	REQUEST_PICKUP	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	Plot 2, Kampala	\N	2026-04-10	14:00-16:00	\N	\N	\N	c96c74d8bae75594035429203	\N	\N	192.0.2.3	2026-04-10 11:25:29.126	2026-04-25 18:37:10.274
c213d6f78d2642a5ec701fe76	REQ-2026-0008	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer E4412B	+256700000154	request-3@example.test	WHATSAPP	MAC	MacBook	Air	\N	Does not power on	SELF_DROPOFF	2026-04-13	08:00-10:00	I will come after work	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	cda0e9d8bc83c2b8bde6046b9	\N	\N	192.0.2.4	2026-04-13 01:42:54.395	2026-04-25 18:36:52.908
c5ffdbe4cc722dccd190bc2b3	REQ-2026-0007	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 1A6AE6	+256700000155	\N	WHATSAPP	PHONE_IPHONE	Apple	iPhone 11 Pro	\N	Water spill on the keyboard	SELF_DROPOFF	2026-04-16	16:00-17:00	I will come after work	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c404fe27755b9eeb133b5c350	\N	\N	192.0.2.5	2026-04-16 15:52:58.068	2026-04-25 18:36:07.868
c640dd5e8264a758a900ffbaf	REQ-2026-0017	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 0378B2	+256700000156	request-5@example.test	WHATSAPP	MAC	Apple	MacBook Air 13 2019	\N	Camera not focusing	SELF_DROPOFF	2026-04-27	10:00-12:00	Please call when it is ready	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	cbc6ab0170d38c1368ee8553e	\N	\N	192.0.2.6	2026-04-26 20:15:48.031	2026-04-26 20:17:12.306
c8157b318bd4a39611d03c0c0	REQ-2026-0018	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 67C1DC	+256700000157	request-6@example.test	WHATSAPP	MAC	Apple	MacBook Pro 14	\N	No sound from the speakers	SELF_DROPOFF	2026-04-27	14:00-16:00	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	cf648f037959028291eb52353	\N	\N	192.0.2.7	2026-04-27 12:04:54.773	2026-04-27 12:05:34.775
c3575b598b0c13410f811b702	REQ-2026-0019	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 034097	+256700000158	request-7@example.test	WHATSAPP	PHONE_IPHONE	Apple	iPhone 14 Plus	\N	Keyboard keys not responding	SELF_DROPOFF	2026-05-01	10:00-12:00	I will come after work	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	cbfb8a06711bb80a05c8d171f	\N	\N	192.0.2.8	2026-05-01 10:30:54.522	2026-05-03 17:33:25.822
c4442d54f4b174b8051a61f47	REQ-2026-0024	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 6AE393	+256700000159	request-8@example.test	WHATSAPP	MAC	macbook pro	13inch	\N	Water spill on the keyboard	SELF_DROPOFF	2026-05-04	12:00-14:00	I will come after work	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	cd6c8296fb1ed40aadf13e3a1	\N	\N	192.0.2.9	2026-05-04 10:31:11.758	2026-05-04 10:32:32.746
c84636f0cfac7fd3a7f2aedd0	REQ-2026-0025	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 887D51	+256700000160	request-9@example.test	WHATSAPP	MAC	Apple	MacBook Pro 14	\N	Water spill on the keyboard	SELF_DROPOFF	2026-05-04	12:00-14:00	Please call when it is ready	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c1c52410a59f81d8b9f465d31	\N	\N	192.0.2.10	2026-05-04 10:31:12.105	2026-05-04 10:32:28.168
cbb191b24c0315160b1c6b94f	REQ-2026-0026	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 6F9734	+256700000161	request-10@example.test	WHATSAPP	WINDOWS_PC	Dell	Latitude 5420	\N	Battery drains fast	SELF_DROPOFF	2026-05-25	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	ceba9351c657cb47261d8d3b1	\N	\N	192.0.2.11	2026-05-24 11:10:50.917	2026-05-24 11:27:27.916
c399b8d2e6b85167bb43c846e	REQ-2026-0028	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 75D313	+256700000162	request-11@example.test	WHATSAPP	WINDOWS_PC	lenovo	Unknown	\N	Overheats and switches off	SELF_DROPOFF	2026-06-06	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c4fdcee50cc0cf11d6975d857	\N	\N	192.0.2.12	2026-06-06 13:12:05.628	2026-06-06 13:13:32.914
ce6c01129d0c71494c24126f5	REQ-2026-0029	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer FA6BE7	+256700000163	request-12@example.test	WHATSAPP	PHONE_IPHONE	iphone	12	\N	Screen flickers	SELF_DROPOFF	2026-06-12	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	ca3b838179bb88dc8cca1166e	\N	\N	192.0.2.13	2026-06-11 13:35:07.291	2026-06-15 14:27:29.043
c9bb6f133959bc7f68a0ec77f	REQ-2026-0030	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 536B47	+256700000164	request-13@example.test	WHATSAPP	WINDOWS_PC	lenovo	\N	\N	Broken hinges	SELF_DROPOFF	2026-07-07	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c6398acda28752cc2b5510dd3	\N	\N	192.0.2.14	2026-07-07 15:01:35.652	2026-07-07 15:40:38.884
ceb0ca18a5ea06004a857f32c	REQ-2026-0036	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer DE47C2	+256700000165	request-14@example.test	WHATSAPP	WINDOWS_PC	lenovo	\N	\N	Slow, freezes after start up	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 14	+256700000166	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c3c30a3f03416d2e60fc382ee	\N	\N	192.0.2.15	2026-07-27 12:40:24.784	2026-07-29 14:03:41.1
ca74f7cca4ae1b8c8a4d57010	REQ-2026-0047	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer B918F8	+256700000167	request-15@example.test	WHATSAPP	MAC	Apple	\N	\N	Keyboard keys not responding	SELF_DROPOFF	2026-08-24	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	cfa860bbd94ca0a9a7df8d514	\N	\N	192.0.2.16	2026-08-24 13:00:01.21	2026-08-24 15:39:17.022
c3eb3ca4a9515a24834107078	REQ-2026-0037	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer A12170	+256700000168	request-16@example.test	WHATSAPP	WINDOWS_PC	Dell	\N	\N	Screen flickers	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 16	+256700000169	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c92ceb4b72faaf5c5d8c9d99f	\N	\N	192.0.2.17	2026-07-27 12:43:01.974	2026-07-29 14:05:31.1
c72ad09c613ab3a20f0c58011	REQ-2026-0038	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 089041	+256700000170	request-17@example.test	WHATSAPP	MAC	Apple	iMac 24	\N	Does not power on	SELF_DROPOFF	2026-07-28	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	cfe9160509e52224264f18bd5	\N	\N	192.0.2.18	2026-07-28 10:24:39.772	2026-07-29 14:05:12.66
cfe9c953c2ce956e708260654	REQ-2026-0039	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer AF5FF7	+256700000171	request-18@example.test	WHATSAPP	WINDOWS_PC	HP Pavilion	Pavilion 15	\N	Screen flickers	SELF_DROPOFF	2026-02-07	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	cbdda512169510427740291f0	\N	\N	192.0.2.19	2026-07-29 07:08:38.687	2026-07-29 14:04:39.732
ce0bb06264f774af5e9a17e4b	REQ-2026-0042	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer E19F50	+256700000172	request-19@example.test	WHATSAPP	WINDOWS_PC	DELL INC	DELL	TEST-SERIAL-19	Battery drains fast	SELF_DROPOFF	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c9e2ca83eaec22aa64cd46ced	ce241b88b6f2412c386929b4c	ca0ac1634f3fea766e9145174	\N	2026-08-06 07:35:40.608	2026-08-06 07:36:18.045
cfe72f293e1596f5e3df6d7e7	REQ-2026-0044	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 829D50	+256700000173	request-20@example.test	WHATSAPP	WINDOWS_PC	HP	ProBook 450 G8	\N	Camera not focusing	SELF_DROPOFF	2026-08-12	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	cfe15c78991c22da8b70da97b	\N	\N	192.0.2.21	2026-08-12 16:45:57.036	2026-08-13 13:30:17.862
c1f124151107baa4d3b1e0161	REQ-2026-0048	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 9A2A23	+256700000174	request-21@example.test	WHATSAPP	MAC	MacBook	Air	\N	Water spill on the keyboard	SELF_DROPOFF	2026-08-25	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c2db7076e2f9cebc07a75c724	\N	\N	192.0.2.22	2026-08-24 13:53:01.361	2026-08-24 13:53:49.381
cfe6baf5dc88fc92f05d8f8e1	REQ-2026-0049	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 497DE4	+256700000175	request-22@example.test	WHATSAPP	WINDOWS_PC	Acer	Aspire 5	TEST-SERIAL-22	Stuck on the logo	SELF_DROPOFF	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c8739fbf7205c5cad3c7ca2e7	cfd9685d4206a5379aa621286	c7b2a8645a80e46d9a4548fd3	\N	2026-08-25 13:08:11.389	2026-08-25 15:35:39.257
cc96adb68cebe1afa486c530c	REQ-2026-0050	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 9557B5	+256700000176	request-23@example.test	WHATSAPP	WINDOWS_PC	Lenovo	\N	\N	Overheats and switches off	SELF_DROPOFF	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	ca92520b6a0b2dbd315c2e470	c86a76adbbe211b162769eda3	c7b2a8645a80e46d9a4548fd3	\N	2026-09-07 12:55:36.81	2026-09-07 14:49:59.726
c8cbf2f88ef9ea5b64232ee3c	REQ-2026-0051	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 5BB2B6	+256700000177	request-24@example.test	WHATSAPP	WINDOWS_PC	Acer	Aspire 5	\N	Cracked screen, touch still works	SELF_DROPOFF	2026-09-08	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c043652a99bca86cdc5140a01	\N	\N	192.0.2.25	2026-09-08 09:02:15.323	2026-09-08 09:06:26.126
c2e2ac092466c5fcaa8cd58e9	REQ-2026-0052	PENDING_FRONT_DESK	PENDING	org_eis_01	Customer 98BD4E	+256700000178	request-25@example.test	WHATSAPP	WINDOWS_PC	Dell	Latitude 5420	TEST-SERIAL-25	Not charging	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	cfd9685d4206a5379aa621286	c7b2a8645a80e46d9a4548fd3	\N	2026-09-08 11:47:15.355	2026-09-08 11:47:15.488
cef5462725f15a98946cb533b	REQ-2026-0053	PENDING_FRONT_DESK	PENDING	org_eis_01	Customer 584F13	+256700000179	request-26@example.test	WHATSAPP	MAC	Apple	**	\N	Wi-Fi keeps dropping	SELF_DROPOFF	2026-09-08	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	192.0.2.27	2026-09-08 12:06:17.107	2026-09-08 12:06:17.107
c4e7248fad9088faaf86f5d31	REQ-2026-0034	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer DD8F42	+256700000180	request-27@example.test	WHATSAPP	WINDOWS_PC	DELL INC	DELL	\N	Does not power on	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 27	+256700000181	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c9c3706f32738cb05caa0e252	cfd9685d4206a5379aa621286	\N	192.0.2.28	2026-07-14 13:31:58.756	2026-08-05 14:49:44.303
c0fab92f3dbac37033f53961d	REQ-2026-0002	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 2E2C89	+256700000182	request-28@example.test	WHATSAPP	WINDOWS_PC	Dell	Latitude 5420	\N	Does not power on	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 28	+256700000183	Example Riders	2026-04-06	09:00	\N	customer	Please tell me the price before you start	\N	\N	\N	\N	\N	\N	\N	cc14c4cb81533bb8462388bf3	\N	\N	192.0.2.29	2026-04-11 14:22:19.462	2026-04-25 18:37:01.794
c6faabb208c05d2e1a42f96e7	REQ-2026-0012	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 769718	+256700000184	request-29@example.test	WHATSAPP	MAC	Apple	iMac 24	\N	Stuck on the logo	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 29	+256700000185	\N	2026-04-13	15:50	\N	customer	\N	\N	\N	\N	\N	\N	\N	\N	c82f6beca3b906d567f51e679	\N	\N	192.0.2.30	2026-04-13 11:49:06.671	2026-04-25 18:36:31.337
c010cb8ce3d25908104e258d3	REQ-2026-0006	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 8F2D1F	+256700000186	request-30@example.test	WHATSAPP	OTHER	JBL	Speaker	\N	Does not power on	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 30	+256700000187	\N	2026-04-17	\N	\N	customer	Please tell me the price before you start	\N	\N	\N	\N	\N	\N	\N	cf0af7e6cb6f2c01bb6c0536c	\N	\N	192.0.2.31	2026-04-14 11:10:21.279	2026-04-25 18:36:20.458
c7031c18a366a578da237fc6d	REQ-2026-0031	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 6B7EA7	+256700000188	request-31@example.test	WHATSAPP	WINDOWS_PC	Asus	Asus	\N	Battery drains fast	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 31	+256700000189	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c119f198ea1cbc26ca2da7f46	\N	\N	192.0.2.32	2026-07-13 06:33:59.599	2026-07-13 08:24:15.43
c68e7cfbcb366f4461afc4d2a	REQ-2026-0032	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 553D3C	+256700000190	request-32@example.test	WHATSAPP	WINDOWS_PC	Dell	Latitude 5420	\N	Wi-Fi keeps dropping	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 32	+256700000191	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	cd5839fbe717e0809b04ea79d	\N	\N	192.0.2.33	2026-07-13 06:55:53.621	2026-07-13 08:24:23.769
c7677d12b1df51d41564b1c23	REQ-2026-0033	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer F6B5E3	+256700000192	request-33@example.test	WHATSAPP	WINDOWS_PC	Asus	Asus	\N	Cracked screen, touch still works	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 33	+256700000193	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c0061b1c8271158202f0a03b6	\N	\N	192.0.2.34	2026-07-13 21:00:10.932	2026-07-14 11:20:32.811
c77523d515f38595ba894f088	REQ-2026-0035	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 189F52	+256700000194	request-34@example.test	WHATSAPP	WINDOWS_PC	Acer	Aspire 5	\N	Does not power on	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 34	+256700000195	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c617fd978aee760a98d0a35d5	\N	\N	192.0.2.35	2026-07-17 10:04:42.218	2026-07-24 10:27:27.322
c66f91506f037f0a2a256250b	REQ-2026-0040	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 6A0922	+256700000196	request-35@example.test	WHATSAPP	WINDOWS_PC	lenovo	\N	\N	Broken hinges	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 35	+256700000197	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c4959fdd7db328005c4ffc3be	\N	\N	192.0.2.36	2026-07-29 07:37:31.59	2026-07-30 11:55:36.593
c85e7becb049e7ebd3bff6f37	REQ-2026-0041	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 896FD3	+256700000198	request-36@example.test	WHATSAPP	WINDOWS_PC	Lenovo	\N	\N	Water spill on the keyboard	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 36	+256700000199	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c541dd6fc77965dc63d0fa9dd	\N	\N	192.0.2.37	2026-07-29 07:41:00.515	2026-07-29 14:04:05.241
cb4cfacf2e5bfb75b870077a8	REQ-2026-0043	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 19F1D2	+256700000200	request-37@example.test	WHATSAPP	WINDOWS_PC	lenovo	Unknown	\N	Keyboard keys not responding	SELF_DROPOFF	2026-08-07	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c67cc83fd5a09abac242d3c08	\N	\N	192.0.2.38	2026-08-06 11:54:50.558	2026-08-06 16:40:05.044
cfec469a81f4a45bc99db4ba9	REQ-2026-0045	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer DD4FA4	+256700000201	request-38@example.test	WHATSAPP	OTHER	Canon	Pixma	\N	Water spill on the keyboard	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	\N	c1e7c748bb76ad8fe1e425b91	cfd9685d4206a5379aa621286	c7a7a672fb660b74cf210f825	\N	2026-08-13 10:12:01.769	2026-08-13 13:14:28.005
ce907d932f8e836b10131b0e8	REQ-2026-0046	CONVERTED_TO_JOB	PENDING	org_eis_01	Customer 8AEC84	+256700000202	request-39@example.test	WHATSAPP	OTHER	Canon	Pixma	\N	Stuck on the logo	SEND_WITH_DELIVERY_PERSON	\N	\N	\N	Courier 39	+256700000203	Example Riders	2026-08-20	\N	\N	shop	Please tell me the price before you start	\N	\N	\N	\N	\N	\N	\N	c91cb4c216c9d409cd611b394	\N	\N	192.0.2.40	2026-08-20 09:03:14.758	2026-08-21 06:48:13.006
\.


--
-- Data for Name: RepairRequestSequence; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."RepairRequestSequence" (id, "orgId", year, value, "updatedAt") FROM stdin;
c7b54b050420fc887d3bf55215de6dee	org_eis_01	2026	53	2026-09-08 12:06:17
\.


--
-- Data for Name: RepairTask; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."RepairTask" (id, "orgId", "jobId", title, description, status, priority, "assignedToId", "dueAt", "completedAt", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Sale; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Sale" (id, "orgId", "branchId", "clientId", "posSessionId", status, "saleNumber", "billingMode", "invoiceNumber", "invoicedAt", currency, "exchangeRateToBase", subtotal, "discountAmount", "vatAmount", "taxApplicable", "totalAmount", "paidAmount", "paidAt", notes, "createdById", "createdAt", "updatedAt", name) FROM stdin;
c758349c188f5c955110e076b	org_eis_01	\N	\N	\N	OPEN	S-202606-0001	CASH	\N	\N	UGX	\N	935000.00	0.00	168300.00	t	1103300.00	0.00	\N	\N	c5204bfc916eb95e5896b0501	2026-06-05 15:19:15.111	2026-06-05 15:20:35.185	\N
c9630100baf584734557a6091	org_eis_01	\N	\N	\N	OPEN	S-202607-0002	CASH	\N	\N	UGX	\N	4007750.00	0.00	721395.00	t	4729145.00	4214750.00	\N	\N	c5204bfc916eb95e5896b0501	2026-07-07 13:57:24.379	2026-07-07 15:31:42.026	\N
c1fd70547a7eca98efdb81f3e	org_eis_01	\N	\N	\N	PAID	S-202607-0003	CASH	\N	\N	UGX	\N	36000.00	0.00	6480.00	t	42480.00	42480.00	2026-07-09 13:33:59.043	\N	c5204bfc916eb95e5896b0501	2026-07-09 13:31:12.315	2026-07-09 13:33:59.044	\N
c3987bab6d910a80d9d79643b	org_eis_01	\N	\N	\N	PAID	S-202607-0004	CASH	\N	\N	UGX	\N	33750.00	0.00	6075.00	t	39825.00	39825.00	2026-07-09 13:38:30.083	\N	c5204bfc916eb95e5896b0501	2026-07-09 13:35:32.803	2026-07-09 13:38:30.084	\N
c9404cf66292f29551a960bd9	org_eis_01	\N	\N	\N	OPEN	S-202607-0005	CASH	\N	\N	UGX	\N	0.00	0.00	0.00	t	0.00	0.00	\N	\N	c5204bfc916eb95e5896b0501	2026-07-17 15:13:51.014	2026-07-17 15:13:51.014	\N
cd9aefcd87a1d8841a80f214d	org_eis_01	\N	\N	\N	OPEN	EAGLE-INFO-SOLUTIONS-S-202608-0001	CASH	\N	\N	UGX	\N	0.00	0.00	0.00	f	0.00	0.00	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 09:06:39.285	2026-08-06 09:06:39.285	\N
c04423f415d156682954c79a5	org_eis_01	\N	\N	\N	OPEN	EAGLE-INFO-SOLUTIONS-S-202608-0002	CASH	\N	\N	UGX	\N	0.00	0.00	0.00	f	0.00	0.00	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 09:06:44.907	2026-08-06 09:06:44.907	\N
c80933441832855b660a91811	org_eis_01	\N	\N	\N	OPEN	EAGLE-INFO-SOLUTIONS-S-202608-0003	CASH	\N	\N	UGX	\N	0.00	0.00	0.00	f	0.00	0.00	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 09:49:22.862	2026-08-06 09:49:22.862	\N
c6bd8b3b5cb7186afc1cc0525	org_eis_01	\N	\N	\N	OPEN	EAGLE-INFO-SOLUTIONS-S-202608-0004	CASH	\N	\N	UGX	\N	0.00	0.00	0.00	f	0.00	0.00	\N	\N	c5204bfc916eb95e5896b0501	2026-08-06 09:55:52.419	2026-08-06 09:55:52.419	\N
ccf5315ae8a9575a37f81688a	org_eis_01	\N	\N	\N	OPEN	EAGLE-INFO-SOLUTIONS-S-202608-0005	CASH	\N	\N	UGX	\N	0.00	0.00	0.00	f	0.00	0.00	\N	\N	c5204bfc916eb95e5896b0501	2026-08-18 17:58:29.578	2026-08-18 17:58:29.578	\N
c9437b08d0fd2e2a4c0e56dad	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202608-0006	CASH	\N	\N	UGX	\N	4068000.00	0.00	0.00	f	4068000.00	4068000.00	2026-08-18 18:35:03.379	\N	c5204bfc916eb95e5896b0501	2026-08-18 18:26:34.549	2026-08-18 18:35:03.379	\N
cca5b08f2307f31bfcdce8882	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202608-0007	CASH	\N	\N	UGX	\N	69000.00	0.00	0.00	f	69000.00	69000.00	2026-08-18 18:38:13.562	\N	c5204bfc916eb95e5896b0501	2026-08-18 18:36:28.295	2026-08-18 18:38:13.563	\N
c813db871a6db919e9e913cab	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202608-0008	CASH	\N	\N	UGX	\N	124000.00	0.00	0.00	f	124000.00	124000.00	2026-08-18 18:39:19.697	\N	c5204bfc916eb95e5896b0501	2026-08-18 18:38:27.413	2026-08-18 18:39:19.698	\N
cb7be23523212569e09d0b546	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202608-0009	CASH	\N	\N	UGX	\N	11500.00	0.00	0.00	f	11500.00	11500.00	2026-08-21 07:18:34.548	\N	c49534bf360c86136c6c382b0	2026-08-21 07:16:00.87	2026-08-21 07:18:34.549	\N
c4c5d0846253f3c678244774e	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202608-0010	CASH	\N	\N	UGX	\N	136000.00	0.00	0.00	f	136000.00	136000.00	2026-08-21 15:18:14.245	\N	c49534bf360c86136c6c382b0	2026-08-21 15:17:24.606	2026-08-21 15:18:14.245	\N
c010dea923e3c9a6250aef08f	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202608-0011	CASH	\N	\N	UGX	\N	40000.00	0.00	0.00	f	40000.00	40000.00	2026-08-21 15:21:07.777	\N	c49534bf360c86136c6c382b0	2026-08-21 15:20:02.125	2026-08-21 15:21:07.778	\N
ccc898b43d374c16ab4cc720c	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202608-0012	CASH	\N	\N	UGX	\N	13000.00	0.00	0.00	f	13000.00	13000.00	2026-08-21 15:22:22.743	\N	c49534bf360c86136c6c382b0	2026-08-21 15:21:28.253	2026-08-21 15:22:22.744	\N
c4d38fa4712f2152ece69070f	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202608-0013	CASH	\N	\N	UGX	\N	12000.00	0.00	0.00	f	12000.00	12000.00	2026-08-21 15:48:19.958	\N	c49534bf360c86136c6c382b0	2026-08-21 15:47:35.979	2026-08-21 15:48:19.959	\N
c760f98e14105e95a6fbbe084	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202608-0014	CASH	\N	\N	UGX	\N	160000.00	0.00	0.00	f	160000.00	160000.00	2026-08-22 09:07:07.058	\N	c49534bf360c86136c6c382b0	2026-08-22 09:06:18.555	2026-08-22 09:07:07.059	\N
c700b85707410e4fecec2fc4e	org_eis_01	\N	\N	\N	OPEN	EAGLE-INFO-SOLUTIONS-S-202608-0015	CASH	\N	\N	UGX	\N	0.00	0.00	0.00	f	0.00	0.00	\N	\N	c2fc583a2caf72b9c98439bf1	2026-08-31 15:46:40.505	2026-08-31 15:46:40.505	\N
c3c49212ec05000e344a20315	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0001	CASH	\N	\N	UGX	\N	27000.00	0.00	0.00	f	27000.00	27000.00	2026-09-07 09:01:09.348	\N	c49534bf360c86136c6c382b0	2026-09-05 12:57:32.762	2026-09-07 09:01:09.348	\N
c378d11d985b9ca2917f7529a	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0002	CASH	\N	\N	UGX	\N	17500.00	0.00	0.00	f	17500.00	35000.00	2026-09-07 09:00:16.378	\N	c49534bf360c86136c6c382b0	2026-09-05 13:02:09.84	2026-09-07 09:00:16.379	\N
cd32c6b3157f0784afddf68eb	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0003	CASH	\N	\N	UGX	\N	216000.00	0.00	0.00	f	216000.00	216000.00	2026-09-05 13:09:40.052	\N	c49534bf360c86136c6c382b0	2026-09-05 13:05:14.539	2026-09-05 13:09:40.053	\N
c220865364f633be0c49421f5	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0004	CASH	\N	\N	UGX	\N	160000.00	0.00	0.00	f	160000.00	160000.00	2026-09-05 13:09:11.646	\N	c49534bf360c86136c6c382b0	2026-09-05 13:06:25.244	2026-09-05 13:09:11.647	\N
ca5731b4ae28c1f58ea8609c1	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0005	CASH	\N	\N	UGX	\N	43500.00	0.00	0.00	f	43500.00	43500.00	2026-09-05 13:08:41.243	\N	c49534bf360c86136c6c382b0	2026-09-05 13:07:37.95	2026-09-05 13:08:41.244	\N
cc3fc079c797c54a79759b192	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0006	CASH	\N	\N	UGX	\N	99000.00	0.00	0.00	f	99000.00	99000.00	2026-09-05 13:29:10.293	\N	c49534bf360c86136c6c382b0	2026-09-05 13:28:03.851	2026-09-05 13:29:10.294	\N
cc2c46e6cba127cad700c06a4	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0007	CASH	\N	\N	UGX	\N	228000.00	0.00	0.00	f	228000.00	228000.00	2026-09-05 13:30:57.736	\N	c49534bf360c86136c6c382b0	2026-09-05 13:29:55.04	2026-09-05 13:30:57.736	\N
c958df340715279e0f7e3a6eb	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0008	CASH	\N	\N	UGX	\N	15000.00	0.00	0.00	f	15000.00	15000.00	2026-09-05 13:32:06.672	\N	c49534bf360c86136c6c382b0	2026-09-05 13:31:34.762	2026-09-05 13:32:06.673	\N
c72287fe8c6abda54109d9df0	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0009	CASH	\N	\N	UGX	\N	31500.00	0.00	0.00	f	31500.00	31500.00	2026-09-05 13:33:41.349	\N	c49534bf360c86136c6c382b0	2026-09-05 13:32:25.471	2026-09-05 13:33:41.35	\N
c23d6fea433da4bb3d64b4ced	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0010	CASH	\N	\N	UGX	\N	55000.00	0.00	0.00	f	55000.00	55000.00	2026-09-05 13:35:50.71	\N	c49534bf360c86136c6c382b0	2026-09-05 13:34:28.172	2026-09-05 13:35:50.71	\N
cbee9de43acc2282e95f38da7	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0011	CASH	\N	\N	UGX	\N	60000.00	0.00	0.00	f	60000.00	60000.00	2026-09-05 13:37:54.588	\N	c49534bf360c86136c6c382b0	2026-09-05 13:37:19.964	2026-09-05 13:37:54.589	\N
c44183abd6108dc59073dc384	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0012	CASH	\N	\N	UGX	\N	58000.00	0.00	0.00	f	58000.00	58000.00	2026-09-05 13:38:54.053	\N	c49534bf360c86136c6c382b0	2026-09-05 13:38:17.087	2026-09-05 13:38:54.054	\N
c9119d5169d3e75befb3aa1a6	org_eis_01	\N	\N	\N	PAID	EAGLE-INFO-SOLUTIONS-S-202609-0013	CASH	\N	\N	UGX	\N	12000.00	0.00	0.00	f	12000.00	12000.00	2026-09-05 13:40:31.607	\N	c49534bf360c86136c6c382b0	2026-09-05 13:39:43.326	2026-09-05 13:40:31.608	\N
\.


--
-- Data for Name: SaleItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."SaleItem" (id, "saleId", "partId", description, quantity, "unitPrice", "lineTotal", "saleUomFactor", "costAtSale", "createdAt") FROM stdin;
c66fbc22b1e948354bf00a82b	c758349c188f5c955110e076b	c8b6923bdb1503abcc2483f73	Wireless mouse	1	935000.00	935000.00	\N	\N	2026-06-05 15:20:34.793
c9e1d0740659396b617ab02ee	c9630100baf584734557a6091	ce2c2b04ef6f9d1fc05cc8ce6	HDMI cable 2m	1	1840000.00	1840000.00	\N	\N	2026-07-07 13:59:15.066
c51ad0ab6c9df9363f244f3b7	c9630100baf584734557a6091	c2d0dc455d9044df4cdcedf22	Phone cable USB-C 1m	1	1840000.00	1840000.00	\N	\N	2026-07-07 14:00:51.965
ce3e6e8eab11df67e23fc1f8a	c9630100baf584734557a6091	c6af2bf62fe5f9d208cff4658	Laptop battery 4 cell (B)	2	92000.00	184000.00	\N	\N	2026-07-07 14:06:49.657
c05c728220191a6aaefee77d0	c9630100baf584734557a6091	ca21edc79340f2d92f05196a6	HDMI cable 2m (C)	1	23000.00	23000.00	\N	\N	2026-07-07 14:08:21.933
c57116c08c4dda22b1824c560	c9630100baf584734557a6091	c09e01e7d307c6a774fb2fb18	Laptop sleeve 13 inch (C)	5	5750.00	28750.00	\N	\N	2026-07-07 14:09:12.502
c717659a0a12f20c0f50b9ac8	c9630100baf584734557a6091	c4e57210059cafe667f0be72b	Phone cable USB-C 1m (C)	1	46000.00	46000.00	\N	\N	2026-07-07 14:10:28.822
c78858941ba2e5c393a6748d2	c9630100baf584734557a6091	c8a5d23091f6c707cf40711e0	Laptop bag 15 inch (C)	1	23000.00	23000.00	\N	\N	2026-07-07 14:11:01.152
c4c93e48fefe99055e66c3098	c9630100baf584734557a6091	ca21edc79340f2d92f05196a6	HDMI cable 2m (C)	1	23000.00	23000.00	\N	\N	2026-07-07 14:11:45.902
cad1b18af99eb81b10e06e834	c1fd70547a7eca98efdb81f3e	c1a37fb9b8b77f52a72001623	Mini PC i5 8/512 (B)	1	36000.00	36000.00	\N	\N	2026-07-09 13:31:55.342
c605dc8bfb5045e77c02b866c	c3987bab6d910a80d9d79643b	ca21edc79340f2d92f05196a6	HDMI cable 2m (C)	1	27000.00	27000.00	\N	\N	2026-07-09 13:36:44.786
c221291649ef6f6906c8eb34c	c3987bab6d910a80d9d79643b	c09e01e7d307c6a774fb2fb18	Laptop sleeve 13 inch (C)	1	6750.00	6750.00	\N	\N	2026-07-09 13:37:12.363
c8abb7326cd9cf615e9a00ba9	c9437b08d0fd2e2a4c0e56dad	c807a7b652e670d714aa2e154	Power cable (C)	2	2034000.00	4068000.00	1.000000	1440000.00	2026-08-18 18:34:23.952
c19b11a5ca78d22e7271ba4cf	cca5b08f2307f31bfcdce8882	c062d4c41d0dfc6b81444cc0b	Hard drive 1TB (B)	1	69000.00	69000.00	1.000000	32775.00	2026-08-18 18:37:53.899
cb4565172f54fcaa6cc124c51	c813db871a6db919e9e913cab	ca21edc79340f2d92f05196a6	HDMI cable 2m (C)	2	62000.00	124000.00	1.000000	21700.00	2026-08-18 18:39:01.378
c5ca22b59445c2d1635a1e9f1	cb7be23523212569e09d0b546	c09e01e7d307c6a774fb2fb18	Laptop sleeve 13 inch (C)	2	5750.00	11500.00	1.000000	2875.00	2026-08-21 07:18:08.141
cd0004cf3e3e62c79dbc8fe41	c4c5d0846253f3c678244774e	c5596a44b9752dc853c4b4bd3	3 pin plug (B)	1	136000.00	136000.00	1.000000	82450.00	2026-08-21 15:17:53.128
c477d3eccd018f9ab66134e92	c010dea923e3c9a6250aef08f	\N	Laptop charger 65W Type-C	1	40000.00	40000.00	1.000000	\N	2026-08-21 15:20:49.838
c0de70f6dc096f19f388530eb	ccc898b43d374c16ab4cc720c	\N	Memory 16GB DDR4	1	13000.00	13000.00	1.000000	\N	2026-08-21 15:22:03.544
cbf49d49db633baeb638d3423	c4d38fa4712f2152ece69070f	\N	USB keyboard	1	12000.00	12000.00	1.000000	\N	2026-08-21 15:47:56.286
ce7f5e32d0594eb03a86e561d	c760f98e14105e95a6fbbe084	\N	Router dual band	1	160000.00	160000.00	1.000000	\N	2026-08-22 09:06:49.128
c64d8b3a6ea594e0283374e15	c3c49212ec05000e344a20315	c1a37fb9b8b77f52a72001623	Mini PC i5 8/512 (B)	1	27000.00	27000.00	1.000000	2700.00	2026-09-05 13:01:18.877
ca923dcb1596afca14478434f	c378d11d985b9ca2917f7529a	c09e01e7d307c6a774fb2fb18	Laptop sleeve 13 inch (C)	2	8750.00	17500.00	1.000000	4375.00	2026-09-05 13:03:00.513
c458e5df3df04b94486cbe5fb	cd32c6b3157f0784afddf68eb	cefe05819da0b330a31b65399	Phone cable USB-C 1m (B)	1	216000.00	216000.00	1.000000	129600.00	2026-09-05 13:06:04.144
cdf31f8852c20666fb7ec70ca	c220865364f633be0c49421f5	\N	Mini PC i5 8/512	1	160000.00	160000.00	1.000000	\N	2026-09-05 13:07:03.866
c92f0f6f7d7deb9b56efec9d6	ca5731b4ae28c1f58ea8609c1	\N	Mini PC i5 8/512	1	43500.00	43500.00	1.000000	\N	2026-09-05 13:08:08.065
c04ac57af3e67987dad34708b	cc3fc079c797c54a79759b192	\N	Laptop sleeve 13 inch	1	99000.00	99000.00	1.000000	\N	2026-09-05 13:28:45.884
c2561d3af7845e65b9285ecd2	cc2c46e6cba127cad700c06a4	\N	Webcam 1080p	1	228000.00	228000.00	1.000000	\N	2026-09-05 13:30:40.564
ccdb08ff29f29e636ea6a363f	c958df340715279e0f7e3a6eb	\N	Desktop tower i3 8/256	1	15000.00	15000.00	1.000000	\N	2026-09-05 13:31:50.61
ceb63a17fdd0e9359af9fd659	c72287fe8c6abda54109d9df0	\N	Laptop charger 65W Type-C	1	31500.00	31500.00	1.000000	\N	2026-09-05 13:33:27.067
cd7e9d22d2565a78c55ab72aa	c23d6fea433da4bb3d64b4ced	c5596a44b9752dc853c4b4bd3	3 pin plug (B)	1	55000.00	55000.00	1.000000	26675.00	2026-09-05 13:35:33.387
cebcbe955e72e36834bc8c093	cbee9de43acc2282e95f38da7	\N	Laptop sleeve 13 inch	1	60000.00	60000.00	1.000000	\N	2026-09-05 13:37:37.953
cecba6d2cacc805988a78fe3a	c44183abd6108dc59073dc384	c298e284ff908e8c4c616fe35	USB keyboard (C)	1	58000.00	58000.00	1.000000	36250.00	2026-09-05 13:38:38.141
c957612cfac8972b72f7a35d2	c9119d5169d3e75befb3aa1a6	ca21edc79340f2d92f05196a6	HDMI cable 2m (C)	1	12000.00	12000.00	1.000000	8400.00	2026-09-05 13:40:15.893
\.


--
-- Data for Name: SalesTarget; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."SalesTarget" (id, "orgId", "userId", "departmentId", "branchId", "setById", "entityType", metric, period, "periodLabel", "targetRevenue", "targetJobs", "targetValue", "actualValue", notes, "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Session; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Session" (id, "expiresAt", token, "ipAddress", "userAgent", "userId", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: SmsUsage; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."SmsUsage" ("orgId", year, month, count) FROM stdin;
\.


--
-- Data for Name: StockCount; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."StockCount" (id, "orgId", "countNumber", status, "locationId", "countedAt", "submittedAt", "approvedAt", note, "createdById", "approvedById", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: StockCountItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."StockCountItem" (id, "stockCountId", "partId", "systemQty", "countedQty", "varianceQty", note, "createdAt") FROM stdin;
\.


--
-- Data for Name: StockLocation; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."StockLocation" (id, "orgId", "branchId", name, code, "isActive", "createdAt", "updatedAt") FROM stdin;
caf21f832e0619eb5a7580af9	org_eis_01	branch_eis_main	Main shop	EIS-SHOP-001	t	2026-05-28 20:14:15.715	2026-08-27 12:55:52.375
c816c56e9aa3105a93dcc09fd	org_eis_01	branch_eis_main	Second shop	EIS-SHOP-002	f	2026-05-28 20:19:59.136	2026-06-05 16:58:10.136
\.


--
-- Data for Name: StockTransfer; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."StockTransfer" (id, "orgId", "transferNumber", status, "fromLocationId", "toLocationId", "requestedAt", "approvedAt", "dispatchedAt", "receivedAt", "cancelledAt", note, "createdById", "approvedById", "dispatchedById", "receivedById", "createdAt", "updatedAt") FROM stdin;
cb4c9f66e6db2df2ea9a9f8a7	org_eis_01	ST-2026-0001	APPROVED	caf21f832e0619eb5a7580af9	c816c56e9aa3105a93dcc09fd	2026-05-28 20:20:31.981	2026-05-28 20:20:43.409	\N	\N	\N	Stock for the second shop	c2fc583a2caf72b9c98439bf1	c2fc583a2caf72b9c98439bf1	\N	\N	2026-05-28 20:20:31.981	2026-05-28 20:20:43.41
\.


--
-- Data for Name: StockTransferItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."StockTransferItem" (id, "transferId", "partId", quantity, "qtyDispatched", "qtyReceived", note, "createdAt", "updatedAt") FROM stdin;
c39f5df897d503c3fb3983f86	cb4c9f66e6db2df2ea9a9f8a7	c62bd465a4287f03784d249f1	50	0	0	\N	2026-05-28 20:20:31.981	2026-05-28 20:20:31.981
\.


--
-- Data for Name: Supplier; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Supplier" (id, "orgId", name, "contactName", email, phone, address, notes, "isActive", "createdAt", "updatedAt") FROM stdin;
c95e4457acc05f2cc6bd81663	org_eis_01	Supplier 1	Contact 1	supplier-1@example.test	\N	\N	\N	t	2026-06-07 08:40:53.031	2026-06-07 08:40:53.031
\.


--
-- Data for Name: SupplierBill; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."SupplierBill" (id, "orgId", "billNumber", "supplierRef", status, "supplierId", "poId", "grnId", currency, "exchangeRateToBase", subtotal, "taxAmount", "totalAmount", "paidAmount", "issuedAt", "dueAt", notes, "createdById", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: SupplierBillItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."SupplierBillItem" (id, "billId", description, quantity, "unitCost", "lineTotal", "createdAt") FROM stdin;
\.


--
-- Data for Name: SupplierPayment; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."SupplierPayment" (id, "orgId", "billId", currency, "exchangeRateToBase", amount, "feeAmount", "baseAmountSent", method, reference, "paidAt", note, "createdById", "createdAt") FROM stdin;
\.


--
-- Data for Name: SupplierPrice; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."SupplierPrice" (id, "orgId", "supplierId", "partId", sku, description, "unitCost", currency, "exchangeRateToBase", "minQuantity", "leadTimeDays", "validFrom", "validTo", "createdAt") FROM stdin;
\.


--
-- Data for Name: SystemAnnouncement; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."SystemAnnouncement" (id, title, body, level, "isActive", "startsAt", "endsAt", "createdById", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: SystemAuditEvent; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."SystemAuditEvent" (id, "orgId", "actorUserId", "entityType", "entityId", action, summary, "beforeJson", "afterJson", "ipAddress", "userAgent", "createdAt") FROM stdin;
\.


--
-- Data for Name: TaxRate; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."TaxRate" (id, "orgId", name, code, rate, "isDefault", "isActive", "appliesToSales", "appliesToPurchases", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: TechnicianPayout; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."TechnicianPayout" (id, "orgId", "jobId", amount, method, reference, note, "paidAt", "recordedById", "createdAt") FROM stdin;
c3d2e161a285832e1b6164b6b	org_eis_01	c23bb3c3bb2f90f0ac5a9f317	110000.00	CASH	\N	\N	2026-08-25 16:02:20.649	c2fc583a2caf72b9c98439bf1	2026-08-25 16:02:20.649
c212eae97e5ae2d4b7cd86ada	org_eis_01	c67cc83fd5a09abac242d3c08	406000.00	CASH	\N	\N	2026-08-25 16:03:30.815	c2fc583a2caf72b9c98439bf1	2026-08-25 16:03:30.815
cc7ecc8841c7980514c67234b	org_eis_01	c0061b1c8271158202f0a03b6	356500.00	CASH	\N	\N	2026-08-27 13:11:00.844	c2fc583a2caf72b9c98439bf1	2026-08-27 13:11:00.844
ca5395e887360fe795856fead	org_eis_01	c964ce74e694790bdf8e17ddc	125000.00	CASH	\N	\N	2026-09-07 12:17:39.603	c2fc583a2caf72b9c98439bf1	2026-09-07 12:17:39.603
c32743cf0f93cfc9245fc3a79	org_eis_01	c617fd978aee760a98d0a35d5	43500.00	CASH	\N	\N	2026-09-07 12:22:10.496	c2fc583a2caf72b9c98439bf1	2026-09-07 12:22:10.496
c2a860ad1c8cedb5bb6c97edf	org_eis_01	c2b22b4f5d39d61e6efbfa621	172500.00	CASH	\N	\N	2026-09-07 13:49:44.619	c2fc583a2caf72b9c98439bf1	2026-09-07 13:49:44.619
\.


--
-- Data for Name: User; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."User" (id, name, email, phone, "emailVerified", image, role, "isActive", "accessMode", "orgId", "branchId", "departmentId", "techType", "employeeId", specializations, "createdAt", "updatedAt") FROM stdin;
c2fc583a2caf72b9c98439bf1	Admin 1	admin1@eagle.test	+256700000204	f	\N	ADMIN	t	FULL	org_eis_01	branch_eis_main	\N	\N	\N	\N	2026-04-10 00:12:35.956	2026-04-19 07:05:19.333
c49534bf360c86136c6c382b0	Admin 2	admin2@eagle.test	\N	t	\N	ADMIN	t	FULL	org_eis_01	branch_eis_main	\N	\N	\N	\N	2026-04-10 00:15:54.934	2026-09-05 12:56:47.042
c5204bfc916eb95e5896b0501	Admin 3	admin3@eagle.test	\N	t	\N	ADMIN	t	FULL	org_eis_01	branch_eis_main	\N	\N	\N	\N	2026-04-10 00:15:56.06	2026-04-27 18:23:59.471
c8e448e0c73bdbce927b2145d	Sales Corporate 1	salescorporate1@eagle.test	+256700000205	t	\N	SALES_CORPORATE	t	FULL	org_eis_01	\N	\N	\N	\N	\N	2026-06-01 17:44:51.813	2026-06-01 17:44:51.813
c3a280cd9a6d8ea7e9da57a0764de9a9	Ops 1	ops1@eagle.test	\N	f	\N	OPS	t	FULL	org_eis_01	\N	\N	\N	\N	\N	2026-07-02 12:07:31.831	2026-07-02 12:07:31.831
c5b257657e754e144a1caef8c94087af	Ops 2	ops2@eagle.test	\N	f	\N	OPS	f	FULL	org_eis_01	\N	\N	\N	\N	\N	2026-08-08 06:58:23.782	2026-08-28 12:12:52.747
c5ca26dc2c7772a13faf75d2b	Technician Internal 1	technicianinternal1@eagle.test	\N	t	\N	TECHNICIAN_INTERNAL	t	FULL	org_eis_01	branch_eis_main	\N	\N	\N	\N	2026-04-10 00:15:59.033	2026-04-10 00:22:07.06
c64ae20131c65b256052364d2	Technician External 1	technicianexternal1@eagle.test	\N	t	\N	TECHNICIAN_EXTERNAL	t	FULL	org_eis_01	branch_eis_main	\N	\N	\N	\N	2026-04-10 00:21:54.315	2026-04-10 00:21:54.315
ce7d59fb9d48e6b62a4abeafd	Technician External 2	technicianexternal2@eagle.test	\N	t	\N	TECHNICIAN_EXTERNAL	t	FULL	org_eis_01	branch_eis_main	\N	\N	\N	\N	2026-04-10 00:21:56.919	2026-04-10 00:21:56.919
c13e3c478ba3b2e65b32c4b63	Technician External 3	technicianexternal3@eagle.test	\N	t	\N	TECHNICIAN_EXTERNAL	t	FULL	org_eis_01	branch_eis_main	\N	\N	\N	\N	2026-04-10 00:21:58.252	2026-04-10 00:21:58.252
cd405b7459427b3d334b8b7f4	Technician External 4	technicianexternal4@eagle.test	\N	t	\N	TECHNICIAN_EXTERNAL	t	FULL	org_eis_01	\N	\N	\N	\N	\N	2026-05-26 08:07:08.82	2026-05-26 08:07:08.82
\.


--
-- Data for Name: UserAccessAudit; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."UserAccessAudit" (id, "targetUserId", "actorUserId", action, detail, "createdAt") FROM stdin;
cd452c596a9063c207e9896a8	c49534bf360c86136c6c382b0	c2fc583a2caf72b9c98439bf1	PERMISSION_UPDATED	{"fromRole":"TECHNICIAN_INTERNAL","toRole":"TECHNICIAN_INTERNAL","added":["can_approve_invoices","can_view_external_quotes","can_view_approved_cost","can_generate_job_cards","can_manage_intake"],"removed":[]}	2026-05-22 10:51:39.532
c2d4d7b44a478ced584ff535c	c8e448e0c73bdbce927b2145d	c2fc583a2caf72b9c98439bf1	PASSWORD_RESET	{"method":"ADMIN_RESET","signedOutAllSessions":true}	2026-08-18 10:53:31.27
c17dd63ac104ab540a70473cf	c49534bf360c86136c6c382b0	c2fc583a2caf72b9c98439bf1	ROLE_AND_PERMISSION_UPDATED	{"fromRole":"TECHNICIAN_INTERNAL","toRole":"OPS","added":["can_review_external_bills","can_view_accounts_summary"],"removed":["can_intake","can_run_internal_repairs","can_view_approved_cost","can_view_job_progress"]}	2026-08-21 07:13:54.204
c949297b4cab76ca740a74b96	c49534bf360c86136c6c382b0	c2fc583a2caf72b9c98439bf1	ROLE_AND_PERMISSION_UPDATED	{"fromRole":"OPS","toRole":"TECH_MANAGER","added":["can_run_internal_repairs","can_view_job_progress","can_view_approved_cost"],"removed":["can_approve_invoices","can_view_accounts_summary"]}	2026-08-28 13:09:18.925
cc3a10b44fa7a434621ac3e50	c49534bf360c86136c6c382b0	c2fc583a2caf72b9c98439bf1	ROLE_AND_PERMISSION_UPDATED	{"fromRole":"TECH_MANAGER","toRole":"ADMIN","added":["can_intake","can_view_accounts_summary","can_approve_invoices"],"removed":[]}	2026-09-05 12:56:47.304
\.


--
-- Data for Name: UserGroup; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."UserGroup" (id, "orgId", name, description, "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: UserGroupMember; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."UserGroupMember" (id, "groupId", "userId", "createdAt") FROM stdin;
\.


--
-- Data for Name: UserGroupPermission; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."UserGroupPermission" (id, "groupId", permission, "createdAt") FROM stdin;
\.


--
-- Data for Name: UserInvite; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."UserInvite" (id, token, email, role, "orgId", "invitedById", "expiresAt", "usedAt", "createdAt") FROM stdin;
\.


--
-- Data for Name: UserPermission; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."UserPermission" (id, "userId", permission, "createdAt") FROM stdin;
c0b8887d8d716fa45c2e56237	c5ca26dc2c7772a13faf75d2b	can_run_internal_repairs	2026-04-10 00:22:08.803
cc854424ebe158a6257128f28	c2fc583a2caf72b9c98439bf1	can_run_internal_repairs	2026-04-10 09:28:55.365
c8687ea00e466200cdefc4694	c2fc583a2caf72b9c98439bf1	can_intake	2026-04-10 09:28:55.726
c4970c7141528ff6536814ad7	c2fc583a2caf72b9c98439bf1	can_manage_intake	2026-04-10 09:28:56.124
c1277ce4a9d19053d6213905e	c2fc583a2caf72b9c98439bf1	can_search_jobs	2026-04-10 09:28:56.503
cc226f89e3aadf4bc2827bd5c	c2fc583a2caf72b9c98439bf1	can_generate_job_cards	2026-04-10 09:28:56.864
ce8ff02b1aec9c8d52c75eadb	c2fc583a2caf72b9c98439bf1	can_view_job_progress	2026-04-10 09:28:57.285
c6f1e81e5e8871b023cb9510b	c2fc583a2caf72b9c98439bf1	can_view_approved_cost	2026-04-10 09:28:57.681
c133481a8fe3cb425520fdeeb	c2fc583a2caf72b9c98439bf1	can_assign_jobs	2026-04-10 09:28:58.064
c9a5809c6a715a6be17dfc660	c2fc583a2caf72b9c98439bf1	can_view_external_updates	2026-04-10 09:28:58.442
c9d3723c94c3a766da1c75d39	c2fc583a2caf72b9c98439bf1	can_view_external_quotes	2026-04-10 09:28:58.859
ce766d9074b3faa85922c8b8b	c2fc583a2caf72b9c98439bf1	can_review_external_bills	2026-04-10 09:28:59.219
caec384599d5d655f10241e11	c2fc583a2caf72b9c98439bf1	can_view_accounts_summary	2026-04-10 09:28:59.602
c1ef0d3db4c96b2ffcd7fad53	c2fc583a2caf72b9c98439bf1	can_approve_invoices	2026-04-10 09:28:59.965
c352502da57e4128299216826	c5204bfc916eb95e5896b0501	can_run_internal_repairs	2026-04-27 18:23:59.61
cc7b26ec60c2ea2753860d884	c5204bfc916eb95e5896b0501	can_intake	2026-04-27 18:23:59.61
c95c994d0bbfc838273ae710b	c5204bfc916eb95e5896b0501	can_manage_intake	2026-04-27 18:23:59.61
caa8fdde8d80d14d9f098f9fc	c5204bfc916eb95e5896b0501	can_search_jobs	2026-04-27 18:23:59.61
cb038b42b67358dd30d24cf39	c5204bfc916eb95e5896b0501	can_generate_job_cards	2026-04-27 18:23:59.61
c5c906539733275858228d104	c5204bfc916eb95e5896b0501	can_view_job_progress	2026-04-27 18:23:59.61
c184b439a67d6c54c927867c5	c5204bfc916eb95e5896b0501	can_view_approved_cost	2026-04-27 18:23:59.61
c9fef1c1b099ecf5f605705ea	c5204bfc916eb95e5896b0501	can_assign_jobs	2026-04-27 18:23:59.61
c6e1e2b0a468bbfec72e537cb	c5204bfc916eb95e5896b0501	can_view_external_updates	2026-04-27 18:23:59.61
cdcd9bee00d33ec29bf07a28c	c5204bfc916eb95e5896b0501	can_view_external_quotes	2026-04-27 18:23:59.61
c362de5d9dd1b75167a8be7fc	c5204bfc916eb95e5896b0501	can_review_external_bills	2026-04-27 18:23:59.61
c7b95411dd1f4dc8d4c3866d6	c5204bfc916eb95e5896b0501	can_view_accounts_summary	2026-04-27 18:23:59.61
ca87e6e16340601d7cf1c6d9f	c5204bfc916eb95e5896b0501	can_approve_invoices	2026-04-27 18:23:59.61
c7f8d25d2a77ca9b8ac013064	c49534bf360c86136c6c382b0	can_run_internal_repairs	2026-09-05 12:56:47.165
cb3fc99ee139a1a50e285af2b	c49534bf360c86136c6c382b0	can_intake	2026-09-05 12:56:47.165
c724c18284afaa105cc478803	c49534bf360c86136c6c382b0	can_manage_intake	2026-09-05 12:56:47.165
c7f4b1a7d0a03862c23440521	c49534bf360c86136c6c382b0	can_search_jobs	2026-09-05 12:56:47.165
cb31fd4a0cdefda937b33301c	c49534bf360c86136c6c382b0	can_generate_job_cards	2026-09-05 12:56:47.165
c40005c8741af4a79b05bb12a	c49534bf360c86136c6c382b0	can_view_job_progress	2026-09-05 12:56:47.165
c64337c5d44cc81d97c3863cb	c49534bf360c86136c6c382b0	can_view_approved_cost	2026-09-05 12:56:47.165
cd6330e411fbbe47fd5c3a663	c49534bf360c86136c6c382b0	can_assign_jobs	2026-09-05 12:56:47.165
cf7a887550ab1bf417a619c70	c49534bf360c86136c6c382b0	can_view_external_updates	2026-09-05 12:56:47.165
c1b82413e75e74d07a07a5387	c49534bf360c86136c6c382b0	can_view_external_quotes	2026-09-05 12:56:47.165
cb85591c909a99a6d6259a2d3	c49534bf360c86136c6c382b0	can_review_external_bills	2026-09-05 12:56:47.165
cd34e56644ea82ea5361e7839	c49534bf360c86136c6c382b0	can_view_accounts_summary	2026-09-05 12:56:47.165
c9bb03ba8c6c422a6b78eab8f	c49534bf360c86136c6c382b0	can_approve_invoices	2026-09-05 12:56:47.165
\.


--
-- Data for Name: Verification; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Verification" (id, identifier, value, "expiresAt", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: WarrantyClaim; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."WarrantyClaim" (id, "orgId", "originalJobId", "warrantyJobId", status, reason, resolution, "openedAt", "closedAt") FROM stdin;
\.


--
-- Data for Name: _prisma_migrations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public._prisma_migrations (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count) FROM stdin;
54edd646-9a5e-4a17-a9d9-444d4455afc9	89b15abaf48fdac3e5717e7dcac816ce9318ce74b3ac9e77bed2519eaec050b5	2026-09-13 06:10:28.593899+00	0_init	\N	\N	2026-09-13 06:10:27.943772+00	1
6f494bb5-831f-4d3a-90bb-997e9f041072	9d534d2a9d092c8ac71a4b2d1a25e1f3ce75e22e964b46eafef1aa1e7b829a18	2026-09-13 18:55:21.855914+00	20260913120000_sms_usage	\N	\N	2026-09-13 18:55:21.835995+00	1
b5aaaaed-5f11-4f82-ba2d-09c3dbc520bd	4fa98a488ebd3f5b410f46d8b90a0a4e4bad20ada265943016cbd9a5bcec0f92	2026-09-21 08:50:25.52929+00	20260921120000_expense_payments_and_monthly_sequences	\N	\N	2026-09-21 08:50:25.498468+00	1
\.


--
-- Name: Account Account_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Account"
    ADD CONSTRAINT "Account_pkey" PRIMARY KEY (id);


--
-- Name: AiFeedback AiFeedback_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiFeedback"
    ADD CONSTRAINT "AiFeedback_pkey" PRIMARY KEY (id);


--
-- Name: AiKnowledgeArticle AiKnowledgeArticle_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiKnowledgeArticle"
    ADD CONSTRAINT "AiKnowledgeArticle_pkey" PRIMARY KEY (id);


--
-- Name: AiOrgSettings AiOrgSettings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiOrgSettings"
    ADD CONSTRAINT "AiOrgSettings_pkey" PRIMARY KEY ("orgId");


--
-- Name: AiPromptLog AiPromptLog_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AiPromptLog"
    ADD CONSTRAINT "AiPromptLog_pkey" PRIMARY KEY (id);


--
-- Name: AuditLog AuditLog_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AuditLog"
    ADD CONSTRAINT "AuditLog_pkey" PRIMARY KEY (id);


--
-- Name: BankAccount BankAccount_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."BankAccount"
    ADD CONSTRAINT "BankAccount_pkey" PRIMARY KEY (id);


--
-- Name: BankTransaction BankTransaction_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."BankTransaction"
    ADD CONSTRAINT "BankTransaction_pkey" PRIMARY KEY (id);


--
-- Name: BillingEvent BillingEvent_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."BillingEvent"
    ADD CONSTRAINT "BillingEvent_pkey" PRIMARY KEY (id);


--
-- Name: Branch Branch_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Branch"
    ADD CONSTRAINT "Branch_pkey" PRIMARY KEY (id);


--
-- Name: CampaignContact CampaignContact_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CampaignContact"
    ADD CONSTRAINT "CampaignContact_pkey" PRIMARY KEY (id);


--
-- Name: Campaign Campaign_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Campaign"
    ADD CONSTRAINT "Campaign_pkey" PRIMARY KEY (id);


--
-- Name: CashierShift CashierShift_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CashierShift"
    ADD CONSTRAINT "CashierShift_pkey" PRIMARY KEY (id);


--
-- Name: ChartOfAccount ChartOfAccount_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChartOfAccount"
    ADD CONSTRAINT "ChartOfAccount_pkey" PRIMARY KEY (id);


--
-- Name: ClientMergeRecord ClientMergeRecord_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ClientMergeRecord"
    ADD CONSTRAINT "ClientMergeRecord_pkey" PRIMARY KEY (id);


--
-- Name: ClientNote ClientNote_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ClientNote"
    ADD CONSTRAINT "ClientNote_pkey" PRIMARY KEY (id);


--
-- Name: Client Client_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Client"
    ADD CONSTRAINT "Client_pkey" PRIMARY KEY (id);


--
-- Name: CommunicationPolicy CommunicationPolicy_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CommunicationPolicy"
    ADD CONSTRAINT "CommunicationPolicy_pkey" PRIMARY KEY (id);


--
-- Name: CommunicationTemplateVersion CommunicationTemplateVersion_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CommunicationTemplateVersion"
    ADD CONSTRAINT "CommunicationTemplateVersion_pkey" PRIMARY KEY (id);


--
-- Name: CommunicationTemplate CommunicationTemplate_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CommunicationTemplate"
    ADD CONSTRAINT "CommunicationTemplate_pkey" PRIMARY KEY (id);


--
-- Name: Complaint Complaint_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Complaint"
    ADD CONSTRAINT "Complaint_pkey" PRIMARY KEY (id);


--
-- Name: ConversationMessage ConversationMessage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ConversationMessage"
    ADD CONSTRAINT "ConversationMessage_pkey" PRIMARY KEY (id);


--
-- Name: Conversation Conversation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Conversation"
    ADD CONSTRAINT "Conversation_pkey" PRIMARY KEY (id);


--
-- Name: CreditNoteItem CreditNoteItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CreditNoteItem"
    ADD CONSTRAINT "CreditNoteItem_pkey" PRIMARY KEY (id);


--
-- Name: CreditNote CreditNote_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CreditNote"
    ADD CONSTRAINT "CreditNote_pkey" PRIMARY KEY (id);


--
-- Name: CustomerApproval CustomerApproval_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CustomerApproval"
    ADD CONSTRAINT "CustomerApproval_pkey" PRIMARY KEY (id);


--
-- Name: CustomerConsent CustomerConsent_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CustomerConsent"
    ADD CONSTRAINT "CustomerConsent_pkey" PRIMARY KEY (id);


--
-- Name: DeliveryNoteItem DeliveryNoteItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeliveryNoteItem"
    ADD CONSTRAINT "DeliveryNoteItem_pkey" PRIMARY KEY (id);


--
-- Name: DeliveryNote DeliveryNote_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeliveryNote"
    ADD CONSTRAINT "DeliveryNote_pkey" PRIMARY KEY (id);


--
-- Name: Department Department_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Department"
    ADD CONSTRAINT "Department_pkey" PRIMARY KEY (id);


--
-- Name: DeviceSpecification DeviceSpecification_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeviceSpecification"
    ADD CONSTRAINT "DeviceSpecification_pkey" PRIMARY KEY (id);


--
-- Name: Device Device_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Device"
    ADD CONSTRAINT "Device_pkey" PRIMARY KEY (id);


--
-- Name: DiagnosisReport DiagnosisReport_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DiagnosisReport"
    ADD CONSTRAINT "DiagnosisReport_pkey" PRIMARY KEY (id);


--
-- Name: DocumentBrandingSettings DocumentBrandingSettings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DocumentBrandingSettings"
    ADD CONSTRAINT "DocumentBrandingSettings_pkey" PRIMARY KEY (id);


--
-- Name: DocumentSequence DocumentSequence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DocumentSequence"
    ADD CONSTRAINT "DocumentSequence_pkey" PRIMARY KEY (id);


--
-- Name: DocumentTaxLine DocumentTaxLine_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DocumentTaxLine"
    ADD CONSTRAINT "DocumentTaxLine_pkey" PRIMARY KEY (id);


--
-- Name: ExpensePayment ExpensePayment_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ExpensePayment"
    ADD CONSTRAINT "ExpensePayment_pkey" PRIMARY KEY (id);


--
-- Name: Expense Expense_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Expense"
    ADD CONSTRAINT "Expense_pkey" PRIMARY KEY (id);


--
-- Name: FieldVisit FieldVisit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FieldVisit"
    ADD CONSTRAINT "FieldVisit_pkey" PRIMARY KEY (id);


--
-- Name: FileAsset FileAsset_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FileAsset"
    ADD CONSTRAINT "FileAsset_pkey" PRIMARY KEY (id);


--
-- Name: FxReferenceRate FxReferenceRate_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FxReferenceRate"
    ADD CONSTRAINT "FxReferenceRate_pkey" PRIMARY KEY (id);


--
-- Name: GoodsReceivedItem GoodsReceivedItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."GoodsReceivedItem"
    ADD CONSTRAINT "GoodsReceivedItem_pkey" PRIMARY KEY (id);


--
-- Name: GoodsReceived GoodsReceived_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."GoodsReceived"
    ADD CONSTRAINT "GoodsReceived_pkey" PRIMARY KEY (id);


--
-- Name: InboundMessage InboundMessage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."InboundMessage"
    ADD CONSTRAINT "InboundMessage_pkey" PRIMARY KEY (id);


--
-- Name: InventoryCategory InventoryCategory_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."InventoryCategory"
    ADD CONSTRAINT "InventoryCategory_pkey" PRIMARY KEY (id);


--
-- Name: InvoiceAttachment InvoiceAttachment_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."InvoiceAttachment"
    ADD CONSTRAINT "InvoiceAttachment_pkey" PRIMARY KEY (id);


--
-- Name: InvoiceLine InvoiceLine_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."InvoiceLine"
    ADD CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY (id);


--
-- Name: Invoice Invoice_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Invoice"
    ADD CONSTRAINT "Invoice_pkey" PRIMARY KEY (id);


--
-- Name: JobAssignmentHistory JobAssignmentHistory_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."JobAssignmentHistory"
    ADD CONSTRAINT "JobAssignmentHistory_pkey" PRIMARY KEY (id);


--
-- Name: JobStatusHistory JobStatusHistory_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."JobStatusHistory"
    ADD CONSTRAINT "JobStatusHistory_pkey" PRIMARY KEY (id);


--
-- Name: Job Job_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Job"
    ADD CONSTRAINT "Job_pkey" PRIMARY KEY (id);


--
-- Name: JournalEntry JournalEntry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."JournalEntry"
    ADD CONSTRAINT "JournalEntry_pkey" PRIMARY KEY (id);


--
-- Name: JournalLine JournalLine_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."JournalLine"
    ADD CONSTRAINT "JournalLine_pkey" PRIMARY KEY (id);


--
-- Name: LeadActivity LeadActivity_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."LeadActivity"
    ADD CONSTRAINT "LeadActivity_pkey" PRIMARY KEY (id);


--
-- Name: Lead Lead_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Lead"
    ADD CONSTRAINT "Lead_pkey" PRIMARY KEY (id);


--
-- Name: NotificationPreferences NotificationPreferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."NotificationPreferences"
    ADD CONSTRAINT "NotificationPreferences_pkey" PRIMARY KEY (id);


--
-- Name: Notification Notification_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Notification"
    ADD CONSTRAINT "Notification_pkey" PRIMARY KEY (id);


--
-- Name: OneTimeExternalTechAssignment OneTimeExternalTechAssignment_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OneTimeExternalTechAssignment"
    ADD CONSTRAINT "OneTimeExternalTechAssignment_pkey" PRIMARY KEY (id);


--
-- Name: OrgFeatureEntitlement OrgFeatureEntitlement_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OrgFeatureEntitlement"
    ADD CONSTRAINT "OrgFeatureEntitlement_pkey" PRIMARY KEY (id);


--
-- Name: OrgModuleGrant OrgModuleGrant_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OrgModuleGrant"
    ADD CONSTRAINT "OrgModuleGrant_pkey" PRIMARY KEY ("orgId", module);


--
-- Name: OrgSubscriptionEvent OrgSubscriptionEvent_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OrgSubscriptionEvent"
    ADD CONSTRAINT "OrgSubscriptionEvent_pkey" PRIMARY KEY (id);


--
-- Name: OrgUsageSnapshot OrgUsageSnapshot_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OrgUsageSnapshot"
    ADD CONSTRAINT "OrgUsageSnapshot_pkey" PRIMARY KEY (id);


--
-- Name: OrgWhatsAppConfig OrgWhatsAppConfig_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OrgWhatsAppConfig"
    ADD CONSTRAINT "OrgWhatsAppConfig_pkey" PRIMARY KEY ("orgId");


--
-- Name: Organization Organization_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Organization"
    ADD CONSTRAINT "Organization_pkey" PRIMARY KEY (id);


--
-- Name: OutboundMessage OutboundMessage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OutboundMessage"
    ADD CONSTRAINT "OutboundMessage_pkey" PRIMARY KEY (id);


--
-- Name: PartLocationStock PartLocationStock_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PartLocationStock"
    ADD CONSTRAINT "PartLocationStock_pkey" PRIMARY KEY (id);


--
-- Name: PartReservation PartReservation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PartReservation"
    ADD CONSTRAINT "PartReservation_pkey" PRIMARY KEY (id);


--
-- Name: PartStockTransaction PartStockTransaction_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PartStockTransaction"
    ADD CONSTRAINT "PartStockTransaction_pkey" PRIMARY KEY (id);


--
-- Name: Part Part_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Part"
    ADD CONSTRAINT "Part_pkey" PRIMARY KEY (id);


--
-- Name: PaymentAllocation PaymentAllocation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PaymentAllocation"
    ADD CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY (id);


--
-- Name: PaymentReminderSettings PaymentReminderSettings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PaymentReminderSettings"
    ADD CONSTRAINT "PaymentReminderSettings_pkey" PRIMARY KEY (id);


--
-- Name: Payment Payment_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Payment"
    ADD CONSTRAINT "Payment_pkey" PRIMARY KEY (id);


--
-- Name: Photo Photo_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Photo"
    ADD CONSTRAINT "Photo_pkey" PRIMARY KEY (id);


--
-- Name: PlatformSetting PlatformSetting_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PlatformSetting"
    ADD CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY (key);


--
-- Name: PortalSession PortalSession_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PortalSession"
    ADD CONSTRAINT "PortalSession_pkey" PRIMARY KEY (id);


--
-- Name: PortalUserClient PortalUserClient_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PortalUserClient"
    ADD CONSTRAINT "PortalUserClient_pkey" PRIMARY KEY (id);


--
-- Name: PortalUser PortalUser_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PortalUser"
    ADD CONSTRAINT "PortalUser_pkey" PRIMARY KEY (id);


--
-- Name: PosSession PosSession_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PosSession"
    ADD CONSTRAINT "PosSession_pkey" PRIMARY KEY (id);


--
-- Name: PurchaseOrderItem PurchaseOrderItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseOrderItem"
    ADD CONSTRAINT "PurchaseOrderItem_pkey" PRIMARY KEY (id);


--
-- Name: PurchaseOrder PurchaseOrder_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseOrder"
    ADD CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY (id);


--
-- Name: PurchaseRequestItem PurchaseRequestItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseRequestItem"
    ADD CONSTRAINT "PurchaseRequestItem_pkey" PRIMARY KEY (id);


--
-- Name: PurchaseRequest PurchaseRequest_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseRequest"
    ADD CONSTRAINT "PurchaseRequest_pkey" PRIMARY KEY (id);


--
-- Name: QualityCheck QualityCheck_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."QualityCheck"
    ADD CONSTRAINT "QualityCheck_pkey" PRIMARY KEY (id);


--
-- Name: QuotationItem QuotationItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."QuotationItem"
    ADD CONSTRAINT "QuotationItem_pkey" PRIMARY KEY (id);


--
-- Name: Quotation Quotation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Quotation"
    ADD CONSTRAINT "Quotation_pkey" PRIMARY KEY (id);


--
-- Name: RateLimit RateLimit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RateLimit"
    ADD CONSTRAINT "RateLimit_pkey" PRIMARY KEY (key);


--
-- Name: Receipt Receipt_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Receipt"
    ADD CONSTRAINT "Receipt_pkey" PRIMARY KEY (id);


--
-- Name: RecurringExpense RecurringExpense_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringExpense"
    ADD CONSTRAINT "RecurringExpense_pkey" PRIMARY KEY (id);


--
-- Name: RecurringInvoiceItem RecurringInvoiceItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringInvoiceItem"
    ADD CONSTRAINT "RecurringInvoiceItem_pkey" PRIMARY KEY (id);


--
-- Name: RecurringInvoice RecurringInvoice_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringInvoice"
    ADD CONSTRAINT "RecurringInvoice_pkey" PRIMARY KEY (id);


--
-- Name: Refund Refund_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Refund"
    ADD CONSTRAINT "Refund_pkey" PRIMARY KEY (id);


--
-- Name: ReorderRule ReorderRule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ReorderRule"
    ADD CONSTRAINT "ReorderRule_pkey" PRIMARY KEY (id);


--
-- Name: RepairMessage RepairMessage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RepairMessage"
    ADD CONSTRAINT "RepairMessage_pkey" PRIMARY KEY (id);


--
-- Name: RepairRequestSequence RepairRequestSequence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RepairRequestSequence"
    ADD CONSTRAINT "RepairRequestSequence_pkey" PRIMARY KEY (id);


--
-- Name: RepairRequest RepairRequest_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RepairRequest"
    ADD CONSTRAINT "RepairRequest_pkey" PRIMARY KEY (id);


--
-- Name: RepairTask RepairTask_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RepairTask"
    ADD CONSTRAINT "RepairTask_pkey" PRIMARY KEY (id);


--
-- Name: SaleItem SaleItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SaleItem"
    ADD CONSTRAINT "SaleItem_pkey" PRIMARY KEY (id);


--
-- Name: Sale Sale_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Sale"
    ADD CONSTRAINT "Sale_pkey" PRIMARY KEY (id);


--
-- Name: SalesTarget SalesTarget_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SalesTarget"
    ADD CONSTRAINT "SalesTarget_pkey" PRIMARY KEY (id);


--
-- Name: Session Session_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Session"
    ADD CONSTRAINT "Session_pkey" PRIMARY KEY (id);


--
-- Name: SmsUsage SmsUsage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SmsUsage"
    ADD CONSTRAINT "SmsUsage_pkey" PRIMARY KEY ("orgId", year, month);


--
-- Name: StockCountItem StockCountItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockCountItem"
    ADD CONSTRAINT "StockCountItem_pkey" PRIMARY KEY (id);


--
-- Name: StockCount StockCount_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockCount"
    ADD CONSTRAINT "StockCount_pkey" PRIMARY KEY (id);


--
-- Name: StockLocation StockLocation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockLocation"
    ADD CONSTRAINT "StockLocation_pkey" PRIMARY KEY (id);


--
-- Name: StockTransferItem StockTransferItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockTransferItem"
    ADD CONSTRAINT "StockTransferItem_pkey" PRIMARY KEY (id);


--
-- Name: StockTransfer StockTransfer_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockTransfer"
    ADD CONSTRAINT "StockTransfer_pkey" PRIMARY KEY (id);


--
-- Name: SupplierBillItem SupplierBillItem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierBillItem"
    ADD CONSTRAINT "SupplierBillItem_pkey" PRIMARY KEY (id);


--
-- Name: SupplierBill SupplierBill_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierBill"
    ADD CONSTRAINT "SupplierBill_pkey" PRIMARY KEY (id);


--
-- Name: SupplierPayment SupplierPayment_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierPayment"
    ADD CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY (id);


--
-- Name: SupplierPrice SupplierPrice_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierPrice"
    ADD CONSTRAINT "SupplierPrice_pkey" PRIMARY KEY (id);


--
-- Name: Supplier Supplier_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Supplier"
    ADD CONSTRAINT "Supplier_pkey" PRIMARY KEY (id);


--
-- Name: SystemAnnouncement SystemAnnouncement_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SystemAnnouncement"
    ADD CONSTRAINT "SystemAnnouncement_pkey" PRIMARY KEY (id);


--
-- Name: SystemAuditEvent SystemAuditEvent_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SystemAuditEvent"
    ADD CONSTRAINT "SystemAuditEvent_pkey" PRIMARY KEY (id);


--
-- Name: TaxRate TaxRate_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaxRate"
    ADD CONSTRAINT "TaxRate_pkey" PRIMARY KEY (id);


--
-- Name: TechnicianPayout TechnicianPayout_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TechnicianPayout"
    ADD CONSTRAINT "TechnicianPayout_pkey" PRIMARY KEY (id);


--
-- Name: UserAccessAudit UserAccessAudit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserAccessAudit"
    ADD CONSTRAINT "UserAccessAudit_pkey" PRIMARY KEY (id);


--
-- Name: UserGroupMember UserGroupMember_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserGroupMember"
    ADD CONSTRAINT "UserGroupMember_pkey" PRIMARY KEY (id);


--
-- Name: UserGroupPermission UserGroupPermission_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserGroupPermission"
    ADD CONSTRAINT "UserGroupPermission_pkey" PRIMARY KEY (id);


--
-- Name: UserGroup UserGroup_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserGroup"
    ADD CONSTRAINT "UserGroup_pkey" PRIMARY KEY (id);


--
-- Name: UserInvite UserInvite_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserInvite"
    ADD CONSTRAINT "UserInvite_pkey" PRIMARY KEY (id);


--
-- Name: UserPermission UserPermission_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserPermission"
    ADD CONSTRAINT "UserPermission_pkey" PRIMARY KEY (id);


--
-- Name: User User_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."User"
    ADD CONSTRAINT "User_pkey" PRIMARY KEY (id);


--
-- Name: Verification Verification_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Verification"
    ADD CONSTRAINT "Verification_pkey" PRIMARY KEY (id);


--
-- Name: WarrantyClaim WarrantyClaim_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WarrantyClaim"
    ADD CONSTRAINT "WarrantyClaim_pkey" PRIMARY KEY (id);


--
-- Name: _prisma_migrations _prisma_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public._prisma_migrations
    ADD CONSTRAINT _prisma_migrations_pkey PRIMARY KEY (id);


--
-- Name: AiFeedback_orgId_feature_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiFeedback_orgId_feature_createdAt_idx" ON public."AiFeedback" USING btree ("orgId", feature, "createdAt");


--
-- Name: AiFeedback_rating_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiFeedback_rating_createdAt_idx" ON public."AiFeedback" USING btree (rating, "createdAt");


--
-- Name: AiKnowledgeArticle_isActive_updatedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiKnowledgeArticle_isActive_updatedAt_idx" ON public."AiKnowledgeArticle" USING btree ("isActive", "updatedAt");


--
-- Name: AiKnowledgeArticle_orgId_module_isActive_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiKnowledgeArticle_orgId_module_isActive_idx" ON public."AiKnowledgeArticle" USING btree ("orgId", module, "isActive");


--
-- Name: AiPromptLog_orgId_feature_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiPromptLog_orgId_feature_createdAt_idx" ON public."AiPromptLog" USING btree ("orgId", feature, "createdAt");


--
-- Name: AiPromptLog_promptVersion_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AiPromptLog_promptVersion_createdAt_idx" ON public."AiPromptLog" USING btree ("promptVersion", "createdAt");


--
-- Name: AuditLog_jobId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AuditLog_jobId_createdAt_idx" ON public."AuditLog" USING btree ("jobId", "createdAt");


--
-- Name: AuditLog_orgId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AuditLog_orgId_createdAt_idx" ON public."AuditLog" USING btree ("orgId", "createdAt");


--
-- Name: AuditLog_userId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "AuditLog_userId_createdAt_idx" ON public."AuditLog" USING btree ("userId", "createdAt");


--
-- Name: BankAccount_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "BankAccount_orgId_idx" ON public."BankAccount" USING btree ("orgId");


--
-- Name: BankAccount_orgId_ledgerCode_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "BankAccount_orgId_ledgerCode_idx" ON public."BankAccount" USING btree ("orgId", "ledgerCode");


--
-- Name: BankTransaction_bankAccountId_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "BankTransaction_bankAccountId_date_idx" ON public."BankTransaction" USING btree ("bankAccountId", date);


--
-- Name: BankTransaction_orgId_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "BankTransaction_orgId_date_idx" ON public."BankTransaction" USING btree ("orgId", date);


--
-- Name: BillingEvent_orgId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "BillingEvent_orgId_createdAt_idx" ON public."BillingEvent" USING btree ("orgId", "createdAt");


--
-- Name: BillingEvent_status_event_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "BillingEvent_status_event_idx" ON public."BillingEvent" USING btree (status, event);


--
-- Name: Branch_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Branch_orgId_idx" ON public."Branch" USING btree ("orgId");


--
-- Name: CampaignContact_campaignId_clientId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "CampaignContact_campaignId_clientId_key" ON public."CampaignContact" USING btree ("campaignId", "clientId");


--
-- Name: CampaignContact_campaignId_leadId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "CampaignContact_campaignId_leadId_key" ON public."CampaignContact" USING btree ("campaignId", "leadId");


--
-- Name: CampaignContact_campaignId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CampaignContact_campaignId_status_idx" ON public."CampaignContact" USING btree ("campaignId", status);


--
-- Name: CampaignContact_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CampaignContact_orgId_idx" ON public."CampaignContact" USING btree ("orgId");


--
-- Name: Campaign_orgId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Campaign_orgId_status_idx" ON public."Campaign" USING btree ("orgId", status);


--
-- Name: CashierShift_cashierId_openedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CashierShift_cashierId_openedAt_idx" ON public."CashierShift" USING btree ("cashierId", "openedAt");


--
-- Name: CashierShift_orgId_branchId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CashierShift_orgId_branchId_status_idx" ON public."CashierShift" USING btree ("orgId", "branchId", status);


--
-- Name: ChartOfAccount_orgId_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "ChartOfAccount_orgId_code_key" ON public."ChartOfAccount" USING btree ("orgId", code);


--
-- Name: ChartOfAccount_orgId_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ChartOfAccount_orgId_type_idx" ON public."ChartOfAccount" USING btree ("orgId", type);


--
-- Name: ClientMergeRecord_orgId_mergedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ClientMergeRecord_orgId_mergedAt_idx" ON public."ClientMergeRecord" USING btree ("orgId", "mergedAt");


--
-- Name: ClientMergeRecord_sourceClientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ClientMergeRecord_sourceClientId_idx" ON public."ClientMergeRecord" USING btree ("sourceClientId");


--
-- Name: ClientMergeRecord_targetClientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ClientMergeRecord_targetClientId_idx" ON public."ClientMergeRecord" USING btree ("targetClientId");


--
-- Name: Client_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Client_orgId_idx" ON public."Client" USING btree ("orgId");


--
-- Name: Client_orgId_updatedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Client_orgId_updatedAt_idx" ON public."Client" USING btree ("orgId", "updatedAt");


--
-- Name: Client_phone_orgId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Client_phone_orgId_key" ON public."Client" USING btree (phone, "orgId");


--
-- Name: CommunicationPolicy_orgId_templateKey_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CommunicationPolicy_orgId_templateKey_idx" ON public."CommunicationPolicy" USING btree ("orgId", "templateKey");


--
-- Name: CommunicationPolicy_status_orgId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "CommunicationPolicy_status_orgId_key" ON public."CommunicationPolicy" USING btree (status, "orgId");


--
-- Name: CommunicationTemplateVersion_orgId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CommunicationTemplateVersion_orgId_status_idx" ON public."CommunicationTemplateVersion" USING btree ("orgId", status);


--
-- Name: CommunicationTemplateVersion_templateId_version_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "CommunicationTemplateVersion_templateId_version_key" ON public."CommunicationTemplateVersion" USING btree ("templateId", version);


--
-- Name: CommunicationTemplate_key_channel_orgId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "CommunicationTemplate_key_channel_orgId_key" ON public."CommunicationTemplate" USING btree (key, channel, "orgId");


--
-- Name: CommunicationTemplate_orgId_channel_isActive_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CommunicationTemplate_orgId_channel_isActive_idx" ON public."CommunicationTemplate" USING btree ("orgId", channel, "isActive");


--
-- Name: Complaint_complaintNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Complaint_complaintNumber_key" ON public."Complaint" USING btree ("complaintNumber");


--
-- Name: Complaint_jobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Complaint_jobId_idx" ON public."Complaint" USING btree ("jobId");


--
-- Name: Complaint_orgId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Complaint_orgId_createdAt_idx" ON public."Complaint" USING btree ("orgId", "createdAt");


--
-- Name: Complaint_orgId_status_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Complaint_orgId_status_createdAt_idx" ON public."Complaint" USING btree ("orgId", status, "createdAt");


--
-- Name: ConversationMessage_orgId_conversationId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConversationMessage_orgId_conversationId_createdAt_idx" ON public."ConversationMessage" USING btree ("orgId", "conversationId", "createdAt");


--
-- Name: ConversationMessage_providerMessageId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ConversationMessage_providerMessageId_idx" ON public."ConversationMessage" USING btree ("providerMessageId");


--
-- Name: Conversation_clientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Conversation_clientId_idx" ON public."Conversation" USING btree ("clientId");


--
-- Name: Conversation_jobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Conversation_jobId_idx" ON public."Conversation" USING btree ("jobId");


--
-- Name: Conversation_orgId_status_lastMessageAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Conversation_orgId_status_lastMessageAt_idx" ON public."Conversation" USING btree ("orgId", status, "lastMessageAt");


--
-- Name: CreditNoteItem_creditNoteId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CreditNoteItem_creditNoteId_idx" ON public."CreditNoteItem" USING btree ("creditNoteId");


--
-- Name: CreditNoteItem_partId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CreditNoteItem_partId_idx" ON public."CreditNoteItem" USING btree ("partId");


--
-- Name: CreditNote_creditNoteNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "CreditNote_creditNoteNumber_key" ON public."CreditNote" USING btree ("creditNoteNumber");


--
-- Name: CreditNote_invoiceId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CreditNote_invoiceId_idx" ON public."CreditNote" USING btree ("invoiceId");


--
-- Name: CreditNote_orgId_issuedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CreditNote_orgId_issuedAt_idx" ON public."CreditNote" USING btree ("orgId", "issuedAt");


--
-- Name: CreditNote_saleId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CreditNote_saleId_idx" ON public."CreditNote" USING btree ("saleId");


--
-- Name: CustomerApproval_orgId_jobId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CustomerApproval_orgId_jobId_status_idx" ON public."CustomerApproval" USING btree ("orgId", "jobId", status);


--
-- Name: CustomerApproval_orgId_requestedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CustomerApproval_orgId_requestedAt_idx" ON public."CustomerApproval" USING btree ("orgId", "requestedAt");


--
-- Name: CustomerConsent_orgId_capturedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CustomerConsent_orgId_capturedAt_idx" ON public."CustomerConsent" USING btree ("orgId", "capturedAt");


--
-- Name: CustomerConsent_orgId_clientId_consentType_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "CustomerConsent_orgId_clientId_consentType_idx" ON public."CustomerConsent" USING btree ("orgId", "clientId", "consentType");


--
-- Name: DeliveryNoteItem_deliveryNoteId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "DeliveryNoteItem_deliveryNoteId_idx" ON public."DeliveryNoteItem" USING btree ("deliveryNoteId");


--
-- Name: DeliveryNoteItem_partId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "DeliveryNoteItem_partId_idx" ON public."DeliveryNoteItem" USING btree ("partId");


--
-- Name: DeliveryNoteItem_saleItemId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "DeliveryNoteItem_saleItemId_idx" ON public."DeliveryNoteItem" USING btree ("saleItemId");


--
-- Name: DeliveryNote_deliveryNoteNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "DeliveryNote_deliveryNoteNumber_key" ON public."DeliveryNote" USING btree ("deliveryNoteNumber");


--
-- Name: DeliveryNote_invoiceId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "DeliveryNote_invoiceId_idx" ON public."DeliveryNote" USING btree ("invoiceId");


--
-- Name: DeliveryNote_orgId_deliveredAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "DeliveryNote_orgId_deliveredAt_idx" ON public."DeliveryNote" USING btree ("orgId", "deliveredAt");


--
-- Name: DeliveryNote_saleId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "DeliveryNote_saleId_idx" ON public."DeliveryNote" USING btree ("saleId");


--
-- Name: Department_orgId_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Department_orgId_code_key" ON public."Department" USING btree ("orgId", code);


--
-- Name: DeviceSpecification_deviceId_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "DeviceSpecification_deviceId_key_key" ON public."DeviceSpecification" USING btree ("deviceId", key);


--
-- Name: DeviceSpecification_orgId_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "DeviceSpecification_orgId_key_idx" ON public."DeviceSpecification" USING btree ("orgId", key);


--
-- Name: Device_clientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Device_clientId_idx" ON public."Device" USING btree ("clientId");


--
-- Name: Device_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Device_orgId_idx" ON public."Device" USING btree ("orgId");


--
-- Name: Device_serialOrImei_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Device_serialOrImei_idx" ON public."Device" USING btree ("serialOrImei");


--
-- Name: DiagnosisReport_orgId_jobId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "DiagnosisReport_orgId_jobId_createdAt_idx" ON public."DiagnosisReport" USING btree ("orgId", "jobId", "createdAt");


--
-- Name: DocumentBrandingSettings_orgId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "DocumentBrandingSettings_orgId_key" ON public."DocumentBrandingSettings" USING btree ("orgId");


--
-- Name: DocumentSequence_orgId_type_year_month_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "DocumentSequence_orgId_type_year_month_key" ON public."DocumentSequence" USING btree ("orgId", type, year, month);


--
-- Name: DocumentTaxLine_orgId_documentType_documentId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "DocumentTaxLine_orgId_documentType_documentId_idx" ON public."DocumentTaxLine" USING btree ("orgId", "documentType", "documentId");


--
-- Name: ExpensePayment_expenseId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ExpensePayment_expenseId_idx" ON public."ExpensePayment" USING btree ("expenseId");


--
-- Name: ExpensePayment_orgId_paidAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ExpensePayment_orgId_paidAt_idx" ON public."ExpensePayment" USING btree ("orgId", "paidAt");


--
-- Name: Expense_expenseNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Expense_expenseNumber_key" ON public."Expense" USING btree ("expenseNumber");


--
-- Name: Expense_orgId_category_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Expense_orgId_category_idx" ON public."Expense" USING btree ("orgId", category);


--
-- Name: Expense_orgId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Expense_orgId_createdAt_idx" ON public."Expense" USING btree ("orgId", "createdAt");


--
-- Name: Expense_orgId_dueAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Expense_orgId_dueAt_idx" ON public."Expense" USING btree ("orgId", "dueAt");


--
-- Name: Expense_orgId_paidAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Expense_orgId_paidAt_idx" ON public."Expense" USING btree ("orgId", "paidAt");


--
-- Name: Expense_supplierId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Expense_supplierId_idx" ON public."Expense" USING btree ("supplierId");


--
-- Name: FieldVisit_assignedToId_scheduledAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "FieldVisit_assignedToId_scheduledAt_idx" ON public."FieldVisit" USING btree ("assignedToId", "scheduledAt");


--
-- Name: FieldVisit_branchId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "FieldVisit_branchId_idx" ON public."FieldVisit" USING btree ("branchId");


--
-- Name: FieldVisit_jobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "FieldVisit_jobId_idx" ON public."FieldVisit" USING btree ("jobId");


--
-- Name: FieldVisit_orgId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "FieldVisit_orgId_status_idx" ON public."FieldVisit" USING btree ("orgId", status);


--
-- Name: FileAsset_orgId_ownerType_ownerId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "FileAsset_orgId_ownerType_ownerId_idx" ON public."FileAsset" USING btree ("orgId", "ownerType", "ownerId");


--
-- Name: FileAsset_storageKey_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "FileAsset_storageKey_idx" ON public."FileAsset" USING btree ("storageKey");


--
-- Name: FxReferenceRate_base_quote_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "FxReferenceRate_base_quote_key" ON public."FxReferenceRate" USING btree (base, quote);


--
-- Name: FxReferenceRate_fetchedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "FxReferenceRate_fetchedAt_idx" ON public."FxReferenceRate" USING btree ("fetchedAt");


--
-- Name: GoodsReceivedItem_grnId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "GoodsReceivedItem_grnId_idx" ON public."GoodsReceivedItem" USING btree ("grnId");


--
-- Name: GoodsReceivedItem_partId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "GoodsReceivedItem_partId_idx" ON public."GoodsReceivedItem" USING btree ("partId");


--
-- Name: GoodsReceivedItem_poItemId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "GoodsReceivedItem_poItemId_idx" ON public."GoodsReceivedItem" USING btree ("poItemId");


--
-- Name: GoodsReceived_grnNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "GoodsReceived_grnNumber_key" ON public."GoodsReceived" USING btree ("grnNumber");


--
-- Name: GoodsReceived_locationId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "GoodsReceived_locationId_idx" ON public."GoodsReceived" USING btree ("locationId");


--
-- Name: GoodsReceived_orgId_receivedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "GoodsReceived_orgId_receivedAt_idx" ON public."GoodsReceived" USING btree ("orgId", "receivedAt");


--
-- Name: GoodsReceived_poId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "GoodsReceived_poId_idx" ON public."GoodsReceived" USING btree ("poId");


--
-- Name: GoodsReceived_supplierId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "GoodsReceived_supplierId_idx" ON public."GoodsReceived" USING btree ("supplierId");


--
-- Name: InboundMessage_clientId_isRead_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "InboundMessage_clientId_isRead_idx" ON public."InboundMessage" USING btree ("clientId", "isRead");


--
-- Name: InboundMessage_from_timestamp_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "InboundMessage_from_timestamp_idx" ON public."InboundMessage" USING btree ("from", "timestamp");


--
-- Name: InboundMessage_isRead_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "InboundMessage_isRead_createdAt_idx" ON public."InboundMessage" USING btree ("isRead", "createdAt");


--
-- Name: InboundMessage_jobId_timestamp_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "InboundMessage_jobId_timestamp_idx" ON public."InboundMessage" USING btree ("jobId", "timestamp");


--
-- Name: InboundMessage_orgId_isRead_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "InboundMessage_orgId_isRead_createdAt_idx" ON public."InboundMessage" USING btree ("orgId", "isRead", "createdAt");


--
-- Name: InboundMessage_wamid_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "InboundMessage_wamid_key" ON public."InboundMessage" USING btree (wamid);


--
-- Name: InventoryCategory_orgId_isActive_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "InventoryCategory_orgId_isActive_idx" ON public."InventoryCategory" USING btree ("orgId", "isActive");


--
-- Name: InventoryCategory_orgId_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "InventoryCategory_orgId_name_key" ON public."InventoryCategory" USING btree ("orgId", name);


--
-- Name: InvoiceAttachment_invoiceId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "InvoiceAttachment_invoiceId_idx" ON public."InvoiceAttachment" USING btree ("invoiceId");


--
-- Name: InvoiceAttachment_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "InvoiceAttachment_orgId_idx" ON public."InvoiceAttachment" USING btree ("orgId");


--
-- Name: InvoiceLine_orgId_invoiceId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "InvoiceLine_orgId_invoiceId_idx" ON public."InvoiceLine" USING btree ("orgId", "invoiceId");


--
-- Name: InvoiceLine_sourceType_sourceId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "InvoiceLine_sourceType_sourceId_idx" ON public."InvoiceLine" USING btree ("sourceType", "sourceId");


--
-- Name: Invoice_clientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Invoice_clientId_idx" ON public."Invoice" USING btree ("clientId");


--
-- Name: Invoice_invoiceNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Invoice_invoiceNumber_key" ON public."Invoice" USING btree ("invoiceNumber");


--
-- Name: Invoice_jobId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Invoice_jobId_key" ON public."Invoice" USING btree ("jobId");


--
-- Name: Invoice_orgId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Invoice_orgId_createdAt_idx" ON public."Invoice" USING btree ("orgId", "createdAt");


--
-- Name: Invoice_orgId_invoiceType_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Invoice_orgId_invoiceType_idx" ON public."Invoice" USING btree ("orgId", "invoiceType");


--
-- Name: Invoice_orgId_issuedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Invoice_orgId_issuedAt_idx" ON public."Invoice" USING btree ("orgId", "issuedAt");


--
-- Name: Invoice_orgId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Invoice_orgId_status_idx" ON public."Invoice" USING btree ("orgId", status);


--
-- Name: JobAssignmentHistory_assignedToId_startedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "JobAssignmentHistory_assignedToId_startedAt_idx" ON public."JobAssignmentHistory" USING btree ("assignedToId", "startedAt");


--
-- Name: JobAssignmentHistory_orgId_jobId_startedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "JobAssignmentHistory_orgId_jobId_startedAt_idx" ON public."JobAssignmentHistory" USING btree ("orgId", "jobId", "startedAt");


--
-- Name: JobStatusHistory_orgId_jobId_changedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "JobStatusHistory_orgId_jobId_changedAt_idx" ON public."JobStatusHistory" USING btree ("orgId", "jobId", "changedAt");


--
-- Name: JobStatusHistory_orgId_toStatus_changedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "JobStatusHistory_orgId_toStatus_changedAt_idx" ON public."JobStatusHistory" USING btree ("orgId", "toStatus", "changedAt");


--
-- Name: Job_assignedToId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_assignedToId_status_idx" ON public."Job" USING btree ("assignedToId", status);


--
-- Name: Job_clientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_clientId_idx" ON public."Job" USING btree ("clientId");


--
-- Name: Job_completedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_completedAt_idx" ON public."Job" USING btree ("completedAt");


--
-- Name: Job_createdById_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_createdById_idx" ON public."Job" USING btree ("createdById");


--
-- Name: Job_deviceId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_deviceId_idx" ON public."Job" USING btree ("deviceId");


--
-- Name: Job_invoiceNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Job_invoiceNumber_key" ON public."Job" USING btree ("invoiceNumber");


--
-- Name: Job_jobNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Job_jobNumber_key" ON public."Job" USING btree ("jobNumber");


--
-- Name: Job_orgId_completedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_orgId_completedAt_idx" ON public."Job" USING btree ("orgId", "completedAt");


--
-- Name: Job_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_orgId_idx" ON public."Job" USING btree ("orgId");


--
-- Name: Job_orgId_jobNumber_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_orgId_jobNumber_idx" ON public."Job" USING btree ("orgId", "jobNumber");


--
-- Name: Job_orgId_receivedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_orgId_receivedAt_idx" ON public."Job" USING btree ("orgId", "receivedAt");


--
-- Name: Job_orgId_repairPath_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_orgId_repairPath_status_idx" ON public."Job" USING btree ("orgId", "repairPath", status);


--
-- Name: Job_orgId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_orgId_status_idx" ON public."Job" USING btree ("orgId", status);


--
-- Name: Job_quotationNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Job_quotationNumber_key" ON public."Job" USING btree ("quotationNumber");


--
-- Name: Job_repairPath_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_repairPath_idx" ON public."Job" USING btree ("repairPath");


--
-- Name: Job_status_receivedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_status_receivedAt_idx" ON public."Job" USING btree (status, "receivedAt");


--
-- Name: Job_status_updatedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Job_status_updatedAt_idx" ON public."Job" USING btree (status, "updatedAt");


--
-- Name: JournalEntry_orgId_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "JournalEntry_orgId_date_idx" ON public."JournalEntry" USING btree ("orgId", date);


--
-- Name: JournalEntry_orgId_entryNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "JournalEntry_orgId_entryNumber_key" ON public."JournalEntry" USING btree ("orgId", "entryNumber");


--
-- Name: JournalEntry_orgId_reference_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "JournalEntry_orgId_reference_idx" ON public."JournalEntry" USING btree ("orgId", reference);


--
-- Name: JournalEntry_orgId_status_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "JournalEntry_orgId_status_date_idx" ON public."JournalEntry" USING btree ("orgId", status, date);


--
-- Name: JournalEntry_orgId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "JournalEntry_orgId_status_idx" ON public."JournalEntry" USING btree ("orgId", status);


--
-- Name: JournalLine_accountId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "JournalLine_accountId_idx" ON public."JournalLine" USING btree ("accountId");


--
-- Name: JournalLine_journalEntryId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "JournalLine_journalEntryId_idx" ON public."JournalLine" USING btree ("journalEntryId");


--
-- Name: LeadActivity_leadId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "LeadActivity_leadId_createdAt_idx" ON public."LeadActivity" USING btree ("leadId", "createdAt");


--
-- Name: LeadActivity_userId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "LeadActivity_userId_createdAt_idx" ON public."LeadActivity" USING btree ("userId", "createdAt");


--
-- Name: Lead_assignedToId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Lead_assignedToId_idx" ON public."Lead" USING btree ("assignedToId");


--
-- Name: Lead_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Lead_createdAt_idx" ON public."Lead" USING btree ("createdAt");


--
-- Name: Lead_orgId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Lead_orgId_status_idx" ON public."Lead" USING btree ("orgId", status);


--
-- Name: Lead_orgId_updatedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Lead_orgId_updatedAt_idx" ON public."Lead" USING btree ("orgId", "updatedAt");


--
-- Name: NotificationPreferences_userId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "NotificationPreferences_userId_key" ON public."NotificationPreferences" USING btree ("userId");


--
-- Name: Notification_jobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Notification_jobId_idx" ON public."Notification" USING btree ("jobId");


--
-- Name: Notification_orgId_isRead_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Notification_orgId_isRead_createdAt_idx" ON public."Notification" USING btree ("orgId", "isRead", "createdAt");


--
-- Name: Notification_userId_isRead_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Notification_userId_isRead_idx" ON public."Notification" USING btree ("userId", "isRead");


--
-- Name: OneTimeExternalTechAssignment_assignedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OneTimeExternalTechAssignment_assignedAt_idx" ON public."OneTimeExternalTechAssignment" USING btree ("assignedAt");


--
-- Name: OneTimeExternalTechAssignment_jobId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "OneTimeExternalTechAssignment_jobId_key" ON public."OneTimeExternalTechAssignment" USING btree ("jobId");


--
-- Name: OrgFeatureEntitlement_orgId_enabled_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OrgFeatureEntitlement_orgId_enabled_idx" ON public."OrgFeatureEntitlement" USING btree ("orgId", enabled);


--
-- Name: OrgFeatureEntitlement_orgId_feature_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "OrgFeatureEntitlement_orgId_feature_key" ON public."OrgFeatureEntitlement" USING btree ("orgId", feature);


--
-- Name: OrgModuleGrant_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OrgModuleGrant_orgId_idx" ON public."OrgModuleGrant" USING btree ("orgId");


--
-- Name: OrgSubscriptionEvent_orgId_occurredAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OrgSubscriptionEvent_orgId_occurredAt_idx" ON public."OrgSubscriptionEvent" USING btree ("orgId", "occurredAt");


--
-- Name: OrgSubscriptionEvent_provider_providerEventId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OrgSubscriptionEvent_provider_providerEventId_idx" ON public."OrgSubscriptionEvent" USING btree (provider, "providerEventId");


--
-- Name: OrgUsageSnapshot_orgId_metric_capturedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OrgUsageSnapshot_orgId_metric_capturedAt_idx" ON public."OrgUsageSnapshot" USING btree ("orgId", metric, "capturedAt");


--
-- Name: OrgUsageSnapshot_orgId_periodKey_metric_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "OrgUsageSnapshot_orgId_periodKey_metric_key" ON public."OrgUsageSnapshot" USING btree ("orgId", "periodKey", metric);


--
-- Name: OrgWhatsAppConfig_phoneNumberId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OrgWhatsAppConfig_phoneNumberId_idx" ON public."OrgWhatsAppConfig" USING btree ("phoneNumberId");


--
-- Name: Organization_isActive_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Organization_isActive_idx" ON public."Organization" USING btree ("isActive");


--
-- Name: Organization_slug_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Organization_slug_idx" ON public."Organization" USING btree (slug);


--
-- Name: Organization_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Organization_slug_key" ON public."Organization" USING btree (slug);


--
-- Name: OutboundMessage_channel_status_nextAttemptAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OutboundMessage_channel_status_nextAttemptAt_idx" ON public."OutboundMessage" USING btree (channel, status, "nextAttemptAt");


--
-- Name: OutboundMessage_clientId_reminderStage_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OutboundMessage_clientId_reminderStage_idx" ON public."OutboundMessage" USING btree ("clientId", "reminderStage");


--
-- Name: OutboundMessage_invoiceId_reminderStage_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OutboundMessage_invoiceId_reminderStage_idx" ON public."OutboundMessage" USING btree ("invoiceId", "reminderStage");


--
-- Name: OutboundMessage_jobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OutboundMessage_jobId_idx" ON public."OutboundMessage" USING btree ("jobId");


--
-- Name: OutboundMessage_orgId_channel_status_nextAttemptAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OutboundMessage_orgId_channel_status_nextAttemptAt_idx" ON public."OutboundMessage" USING btree ("orgId", channel, status, "nextAttemptAt");


--
-- Name: OutboundMessage_providerMessageId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OutboundMessage_providerMessageId_idx" ON public."OutboundMessage" USING btree ("providerMessageId");


--
-- Name: OutboundMessage_repairRequestId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OutboundMessage_repairRequestId_idx" ON public."OutboundMessage" USING btree ("repairRequestId");


--
-- Name: OutboundMessage_templateKey_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "OutboundMessage_templateKey_idx" ON public."OutboundMessage" USING btree ("templateKey");


--
-- Name: PartLocationStock_orgId_locationId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PartLocationStock_orgId_locationId_idx" ON public."PartLocationStock" USING btree ("orgId", "locationId");


--
-- Name: PartLocationStock_partId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PartLocationStock_partId_idx" ON public."PartLocationStock" USING btree ("partId");


--
-- Name: PartLocationStock_partId_locationId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "PartLocationStock_partId_locationId_key" ON public."PartLocationStock" USING btree ("partId", "locationId");


--
-- Name: PartReservation_jobId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PartReservation_jobId_status_idx" ON public."PartReservation" USING btree ("jobId", status);


--
-- Name: PartReservation_partId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PartReservation_partId_status_idx" ON public."PartReservation" USING btree ("partId", status);


--
-- Name: PartStockTransaction_jobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PartStockTransaction_jobId_idx" ON public."PartStockTransaction" USING btree ("jobId");


--
-- Name: PartStockTransaction_orgId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PartStockTransaction_orgId_createdAt_idx" ON public."PartStockTransaction" USING btree ("orgId", "createdAt");


--
-- Name: PartStockTransaction_partId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PartStockTransaction_partId_createdAt_idx" ON public."PartStockTransaction" USING btree ("partId", "createdAt");


--
-- Name: PartStockTransaction_saleId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PartStockTransaction_saleId_idx" ON public."PartStockTransaction" USING btree ("saleId");


--
-- Name: Part_orgId_isActive_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Part_orgId_isActive_idx" ON public."Part" USING btree ("orgId", "isActive");


--
-- Name: Part_sku_orgId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Part_sku_orgId_key" ON public."Part" USING btree (sku, "orgId");


--
-- Name: PaymentAllocation_orgId_paymentId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PaymentAllocation_orgId_paymentId_idx" ON public."PaymentAllocation" USING btree ("orgId", "paymentId");


--
-- Name: PaymentAllocation_targetType_targetId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PaymentAllocation_targetType_targetId_idx" ON public."PaymentAllocation" USING btree ("targetType", "targetId");


--
-- Name: PaymentReminderSettings_orgId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "PaymentReminderSettings_orgId_key" ON public."PaymentReminderSettings" USING btree ("orgId");


--
-- Name: Payment_invoiceId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Payment_invoiceId_idx" ON public."Payment" USING btree ("invoiceId");


--
-- Name: Payment_orgId_kind_receivedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Payment_orgId_kind_receivedAt_idx" ON public."Payment" USING btree ("orgId", kind, "receivedAt");


--
-- Name: Payment_orgId_receivedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Payment_orgId_receivedAt_idx" ON public."Payment" USING btree ("orgId", "receivedAt");


--
-- Name: Payment_saleId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Payment_saleId_idx" ON public."Payment" USING btree ("saleId");


--
-- Name: Photo_jobId_uploadedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Photo_jobId_uploadedAt_idx" ON public."Photo" USING btree ("jobId", "uploadedAt");


--
-- Name: Photo_jobId_visibility_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Photo_jobId_visibility_idx" ON public."Photo" USING btree ("jobId", visibility);


--
-- Name: Photo_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Photo_orgId_idx" ON public."Photo" USING btree ("orgId");


--
-- Name: PortalSession_portalUserId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PortalSession_portalUserId_idx" ON public."PortalSession" USING btree ("portalUserId");


--
-- Name: PortalSession_token_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "PortalSession_token_key" ON public."PortalSession" USING btree (token);


--
-- Name: PortalUserClient_clientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PortalUserClient_clientId_idx" ON public."PortalUserClient" USING btree ("clientId");


--
-- Name: PortalUserClient_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PortalUserClient_orgId_idx" ON public."PortalUserClient" USING btree ("orgId");


--
-- Name: PortalUserClient_portalUserId_clientId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "PortalUserClient_portalUserId_clientId_key" ON public."PortalUserClient" USING btree ("portalUserId", "clientId");


--
-- Name: PortalUserClient_portalUserId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PortalUserClient_portalUserId_idx" ON public."PortalUserClient" USING btree ("portalUserId");


--
-- Name: PortalUser_clientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PortalUser_clientId_idx" ON public."PortalUser" USING btree ("clientId");


--
-- Name: PortalUser_orgId_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "PortalUser_orgId_email_key" ON public."PortalUser" USING btree ("orgId", email);


--
-- Name: PortalUser_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PortalUser_orgId_idx" ON public."PortalUser" USING btree ("orgId");


--
-- Name: PosSession_branchId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PosSession_branchId_idx" ON public."PosSession" USING btree ("branchId");


--
-- Name: PosSession_operatorId_openedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PosSession_operatorId_openedAt_idx" ON public."PosSession" USING btree ("operatorId", "openedAt");


--
-- Name: PosSession_orgId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PosSession_orgId_status_idx" ON public."PosSession" USING btree ("orgId", status);


--
-- Name: PurchaseOrderItem_poId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PurchaseOrderItem_poId_idx" ON public."PurchaseOrderItem" USING btree ("poId");


--
-- Name: PurchaseOrder_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PurchaseOrder_orgId_idx" ON public."PurchaseOrder" USING btree ("orgId");


--
-- Name: PurchaseOrder_supplierId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PurchaseOrder_supplierId_idx" ON public."PurchaseOrder" USING btree ("supplierId");


--
-- Name: PurchaseRequestItem_partId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PurchaseRequestItem_partId_idx" ON public."PurchaseRequestItem" USING btree ("partId");


--
-- Name: PurchaseRequestItem_requestId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PurchaseRequestItem_requestId_idx" ON public."PurchaseRequestItem" USING btree ("requestId");


--
-- Name: PurchaseRequest_orgId_status_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PurchaseRequest_orgId_status_createdAt_idx" ON public."PurchaseRequest" USING btree ("orgId", status, "createdAt");


--
-- Name: PurchaseRequest_requestNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "PurchaseRequest_requestNumber_key" ON public."PurchaseRequest" USING btree ("requestNumber");


--
-- Name: PurchaseRequest_requestedById_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PurchaseRequest_requestedById_idx" ON public."PurchaseRequest" USING btree ("requestedById");


--
-- Name: PurchaseRequest_supplierId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "PurchaseRequest_supplierId_idx" ON public."PurchaseRequest" USING btree ("supplierId");


--
-- Name: QualityCheck_orgId_jobId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "QualityCheck_orgId_jobId_status_idx" ON public."QualityCheck" USING btree ("orgId", "jobId", status);


--
-- Name: QuotationItem_partId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "QuotationItem_partId_idx" ON public."QuotationItem" USING btree ("partId");


--
-- Name: QuotationItem_quotationId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "QuotationItem_quotationId_idx" ON public."QuotationItem" USING btree ("quotationId");


--
-- Name: Quotation_clientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Quotation_clientId_idx" ON public."Quotation" USING btree ("clientId");


--
-- Name: Quotation_convertedToInvoiceId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Quotation_convertedToInvoiceId_key" ON public."Quotation" USING btree ("convertedToInvoiceId");


--
-- Name: Quotation_jobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Quotation_jobId_idx" ON public."Quotation" USING btree ("jobId");


--
-- Name: Quotation_leadId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Quotation_leadId_idx" ON public."Quotation" USING btree ("leadId");


--
-- Name: Quotation_orgId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Quotation_orgId_createdAt_idx" ON public."Quotation" USING btree ("orgId", "createdAt");


--
-- Name: Quotation_orgId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Quotation_orgId_status_idx" ON public."Quotation" USING btree ("orgId", status);


--
-- Name: Quotation_quoteNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Quotation_quoteNumber_key" ON public."Quotation" USING btree ("quoteNumber");


--
-- Name: RateLimit_resetAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RateLimit_resetAt_idx" ON public."RateLimit" USING btree ("resetAt");


--
-- Name: Receipt_clientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Receipt_clientId_idx" ON public."Receipt" USING btree ("clientId");


--
-- Name: Receipt_invoiceId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Receipt_invoiceId_idx" ON public."Receipt" USING btree ("invoiceId");


--
-- Name: Receipt_orgId_issuedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Receipt_orgId_issuedAt_idx" ON public."Receipt" USING btree ("orgId", "issuedAt");


--
-- Name: Receipt_orgId_paymentId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Receipt_orgId_paymentId_key" ON public."Receipt" USING btree ("orgId", "paymentId");


--
-- Name: Receipt_paymentId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Receipt_paymentId_idx" ON public."Receipt" USING btree ("paymentId");


--
-- Name: Receipt_receiptNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Receipt_receiptNumber_key" ON public."Receipt" USING btree ("receiptNumber");


--
-- Name: Receipt_saleId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Receipt_saleId_idx" ON public."Receipt" USING btree ("saleId");


--
-- Name: RecurringExpense_orgId_isActive_nextDueAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RecurringExpense_orgId_isActive_nextDueAt_idx" ON public."RecurringExpense" USING btree ("orgId", "isActive", "nextDueAt");


--
-- Name: RecurringExpense_supplierId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RecurringExpense_supplierId_idx" ON public."RecurringExpense" USING btree ("supplierId");


--
-- Name: RecurringInvoiceItem_recurringInvoiceId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RecurringInvoiceItem_recurringInvoiceId_idx" ON public."RecurringInvoiceItem" USING btree ("recurringInvoiceId");


--
-- Name: RecurringInvoice_clientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RecurringInvoice_clientId_idx" ON public."RecurringInvoice" USING btree ("clientId");


--
-- Name: RecurringInvoice_orgId_isActive_nextDueAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RecurringInvoice_orgId_isActive_nextDueAt_idx" ON public."RecurringInvoice" USING btree ("orgId", "isActive", "nextDueAt");


--
-- Name: Refund_creditNoteId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Refund_creditNoteId_idx" ON public."Refund" USING btree ("creditNoteId");


--
-- Name: Refund_invoiceId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Refund_invoiceId_idx" ON public."Refund" USING btree ("invoiceId");


--
-- Name: Refund_orgId_refundedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Refund_orgId_refundedAt_idx" ON public."Refund" USING btree ("orgId", "refundedAt");


--
-- Name: Refund_saleId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Refund_saleId_idx" ON public."Refund" USING btree ("saleId");


--
-- Name: ReorderRule_orgId_isActive_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "ReorderRule_orgId_isActive_idx" ON public."ReorderRule" USING btree ("orgId", "isActive");


--
-- Name: ReorderRule_partId_locationId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "ReorderRule_partId_locationId_key" ON public."ReorderRule" USING btree ("partId", "locationId");


--
-- Name: RepairMessage_jobId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RepairMessage_jobId_createdAt_idx" ON public."RepairMessage" USING btree ("jobId", "createdAt");


--
-- Name: RepairMessage_orgId_jobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RepairMessage_orgId_jobId_idx" ON public."RepairMessage" USING btree ("orgId", "jobId");


--
-- Name: RepairRequestSequence_orgId_year_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "RepairRequestSequence_orgId_year_key" ON public."RepairRequestSequence" USING btree ("orgId", year);


--
-- Name: RepairRequest_clientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RepairRequest_clientId_idx" ON public."RepairRequest" USING btree ("clientId");


--
-- Name: RepairRequest_orgId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RepairRequest_orgId_createdAt_idx" ON public."RepairRequest" USING btree ("orgId", "createdAt");


--
-- Name: RepairRequest_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RepairRequest_phone_idx" ON public."RepairRequest" USING btree (phone);


--
-- Name: RepairRequest_requestNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "RepairRequest_requestNumber_key" ON public."RepairRequest" USING btree ("requestNumber");


--
-- Name: RepairRequest_requestStatus_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RepairRequest_requestStatus_createdAt_idx" ON public."RepairRequest" USING btree ("requestStatus", "createdAt");


--
-- Name: RepairTask_assignedToId_status_dueAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RepairTask_assignedToId_status_dueAt_idx" ON public."RepairTask" USING btree ("assignedToId", status, "dueAt");


--
-- Name: RepairTask_orgId_jobId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "RepairTask_orgId_jobId_status_idx" ON public."RepairTask" USING btree ("orgId", "jobId", status);


--
-- Name: SaleItem_partId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SaleItem_partId_idx" ON public."SaleItem" USING btree ("partId");


--
-- Name: SaleItem_saleId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SaleItem_saleId_idx" ON public."SaleItem" USING btree ("saleId");


--
-- Name: Sale_branchId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Sale_branchId_idx" ON public."Sale" USING btree ("branchId");


--
-- Name: Sale_clientId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Sale_clientId_idx" ON public."Sale" USING btree ("clientId");


--
-- Name: Sale_orgId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Sale_orgId_createdAt_idx" ON public."Sale" USING btree ("orgId", "createdAt");


--
-- Name: Sale_orgId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Sale_orgId_status_idx" ON public."Sale" USING btree ("orgId", status);


--
-- Name: Sale_posSessionId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Sale_posSessionId_idx" ON public."Sale" USING btree ("posSessionId");


--
-- Name: Sale_saleNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Sale_saleNumber_key" ON public."Sale" USING btree ("saleNumber");


--
-- Name: SalesTarget_branchId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SalesTarget_branchId_idx" ON public."SalesTarget" USING btree ("branchId");


--
-- Name: SalesTarget_departmentId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SalesTarget_departmentId_idx" ON public."SalesTarget" USING btree ("departmentId");


--
-- Name: SalesTarget_entityType_period_periodLabel_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SalesTarget_entityType_period_periodLabel_idx" ON public."SalesTarget" USING btree ("entityType", period, "periodLabel");


--
-- Name: SalesTarget_orgId_period_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SalesTarget_orgId_period_idx" ON public."SalesTarget" USING btree ("orgId", period);


--
-- Name: SalesTarget_orgId_userId_period_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "SalesTarget_orgId_userId_period_key" ON public."SalesTarget" USING btree ("orgId", "userId", period);


--
-- Name: SalesTarget_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SalesTarget_userId_idx" ON public."SalesTarget" USING btree ("userId");


--
-- Name: Session_token_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Session_token_key" ON public."Session" USING btree (token);


--
-- Name: SmsUsage_year_month_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SmsUsage_year_month_idx" ON public."SmsUsage" USING btree (year, month);


--
-- Name: StockCountItem_partId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "StockCountItem_partId_idx" ON public."StockCountItem" USING btree ("partId");


--
-- Name: StockCountItem_stockCountId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "StockCountItem_stockCountId_idx" ON public."StockCountItem" USING btree ("stockCountId");


--
-- Name: StockCount_countNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "StockCount_countNumber_key" ON public."StockCount" USING btree ("countNumber");


--
-- Name: StockCount_locationId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "StockCount_locationId_idx" ON public."StockCount" USING btree ("locationId");


--
-- Name: StockCount_orgId_status_countedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "StockCount_orgId_status_countedAt_idx" ON public."StockCount" USING btree ("orgId", status, "countedAt");


--
-- Name: StockLocation_orgId_branchId_isActive_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "StockLocation_orgId_branchId_isActive_idx" ON public."StockLocation" USING btree ("orgId", "branchId", "isActive");


--
-- Name: StockLocation_orgId_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "StockLocation_orgId_code_key" ON public."StockLocation" USING btree ("orgId", code);


--
-- Name: StockTransferItem_partId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "StockTransferItem_partId_idx" ON public."StockTransferItem" USING btree ("partId");


--
-- Name: StockTransferItem_transferId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "StockTransferItem_transferId_idx" ON public."StockTransferItem" USING btree ("transferId");


--
-- Name: StockTransfer_fromLocationId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "StockTransfer_fromLocationId_idx" ON public."StockTransfer" USING btree ("fromLocationId");


--
-- Name: StockTransfer_orgId_status_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "StockTransfer_orgId_status_createdAt_idx" ON public."StockTransfer" USING btree ("orgId", status, "createdAt");


--
-- Name: StockTransfer_toLocationId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "StockTransfer_toLocationId_idx" ON public."StockTransfer" USING btree ("toLocationId");


--
-- Name: StockTransfer_transferNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "StockTransfer_transferNumber_key" ON public."StockTransfer" USING btree ("transferNumber");


--
-- Name: SupplierBillItem_billId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SupplierBillItem_billId_idx" ON public."SupplierBillItem" USING btree ("billId");


--
-- Name: SupplierBill_billNumber_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "SupplierBill_billNumber_key" ON public."SupplierBill" USING btree ("billNumber");


--
-- Name: SupplierBill_grnId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SupplierBill_grnId_idx" ON public."SupplierBill" USING btree ("grnId");


--
-- Name: SupplierBill_orgId_issuedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SupplierBill_orgId_issuedAt_idx" ON public."SupplierBill" USING btree ("orgId", "issuedAt");


--
-- Name: SupplierBill_orgId_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SupplierBill_orgId_status_idx" ON public."SupplierBill" USING btree ("orgId", status);


--
-- Name: SupplierBill_poId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SupplierBill_poId_idx" ON public."SupplierBill" USING btree ("poId");


--
-- Name: SupplierBill_supplierId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SupplierBill_supplierId_idx" ON public."SupplierBill" USING btree ("supplierId");


--
-- Name: SupplierPayment_billId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SupplierPayment_billId_idx" ON public."SupplierPayment" USING btree ("billId");


--
-- Name: SupplierPayment_orgId_paidAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SupplierPayment_orgId_paidAt_idx" ON public."SupplierPayment" USING btree ("orgId", "paidAt");


--
-- Name: SupplierPrice_orgId_supplierId_validFrom_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SupplierPrice_orgId_supplierId_validFrom_idx" ON public."SupplierPrice" USING btree ("orgId", "supplierId", "validFrom");


--
-- Name: SupplierPrice_partId_validFrom_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SupplierPrice_partId_validFrom_idx" ON public."SupplierPrice" USING btree ("partId", "validFrom");


--
-- Name: Supplier_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "Supplier_orgId_idx" ON public."Supplier" USING btree ("orgId");


--
-- Name: SystemAnnouncement_isActive_startsAt_endsAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SystemAnnouncement_isActive_startsAt_endsAt_idx" ON public."SystemAnnouncement" USING btree ("isActive", "startsAt", "endsAt");


--
-- Name: SystemAuditEvent_actorUserId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SystemAuditEvent_actorUserId_createdAt_idx" ON public."SystemAuditEvent" USING btree ("actorUserId", "createdAt");


--
-- Name: SystemAuditEvent_entityType_entityId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SystemAuditEvent_entityType_entityId_createdAt_idx" ON public."SystemAuditEvent" USING btree ("entityType", "entityId", "createdAt");


--
-- Name: SystemAuditEvent_orgId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "SystemAuditEvent_orgId_createdAt_idx" ON public."SystemAuditEvent" USING btree ("orgId", "createdAt");


--
-- Name: TaxRate_orgId_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "TaxRate_orgId_code_key" ON public."TaxRate" USING btree ("orgId", code);


--
-- Name: TaxRate_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "TaxRate_orgId_idx" ON public."TaxRate" USING btree ("orgId");


--
-- Name: TechnicianPayout_jobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "TechnicianPayout_jobId_idx" ON public."TechnicianPayout" USING btree ("jobId");


--
-- Name: TechnicianPayout_orgId_paidAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "TechnicianPayout_orgId_paidAt_idx" ON public."TechnicianPayout" USING btree ("orgId", "paidAt");


--
-- Name: UserAccessAudit_actorUserId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "UserAccessAudit_actorUserId_createdAt_idx" ON public."UserAccessAudit" USING btree ("actorUserId", "createdAt");


--
-- Name: UserAccessAudit_targetUserId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "UserAccessAudit_targetUserId_createdAt_idx" ON public."UserAccessAudit" USING btree ("targetUserId", "createdAt");


--
-- Name: UserGroupMember_groupId_userId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "UserGroupMember_groupId_userId_key" ON public."UserGroupMember" USING btree ("groupId", "userId");


--
-- Name: UserGroupMember_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "UserGroupMember_userId_idx" ON public."UserGroupMember" USING btree ("userId");


--
-- Name: UserGroupPermission_groupId_permission_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "UserGroupPermission_groupId_permission_key" ON public."UserGroupPermission" USING btree ("groupId", permission);


--
-- Name: UserGroupPermission_permission_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "UserGroupPermission_permission_idx" ON public."UserGroupPermission" USING btree (permission);


--
-- Name: UserGroup_orgId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "UserGroup_orgId_createdAt_idx" ON public."UserGroup" USING btree ("orgId", "createdAt");


--
-- Name: UserGroup_orgId_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "UserGroup_orgId_name_key" ON public."UserGroup" USING btree ("orgId", name);


--
-- Name: UserInvite_email_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "UserInvite_email_orgId_idx" ON public."UserInvite" USING btree (email, "orgId");


--
-- Name: UserInvite_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "UserInvite_orgId_idx" ON public."UserInvite" USING btree ("orgId");


--
-- Name: UserInvite_token_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "UserInvite_token_idx" ON public."UserInvite" USING btree (token);


--
-- Name: UserInvite_token_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "UserInvite_token_key" ON public."UserInvite" USING btree (token);


--
-- Name: UserPermission_permission_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "UserPermission_permission_idx" ON public."UserPermission" USING btree (permission);


--
-- Name: UserPermission_userId_permission_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "UserPermission_userId_permission_key" ON public."UserPermission" USING btree ("userId", permission);


--
-- Name: User_branchId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "User_branchId_idx" ON public."User" USING btree ("branchId");


--
-- Name: User_departmentId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "User_departmentId_idx" ON public."User" USING btree ("departmentId");


--
-- Name: User_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "User_email_key" ON public."User" USING btree (email);


--
-- Name: User_orgId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "User_orgId_idx" ON public."User" USING btree ("orgId");


--
-- Name: WarrantyClaim_orgId_status_openedAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "WarrantyClaim_orgId_status_openedAt_idx" ON public."WarrantyClaim" USING btree ("orgId", status, "openedAt");


--
-- Name: WarrantyClaim_originalJobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "WarrantyClaim_originalJobId_idx" ON public."WarrantyClaim" USING btree ("originalJobId");


--
-- Name: WarrantyClaim_warrantyJobId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "WarrantyClaim_warrantyJobId_idx" ON public."WarrantyClaim" USING btree ("warrantyJobId");


--
-- Name: Account Account_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Account"
    ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: AuditLog AuditLog_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AuditLog"
    ADD CONSTRAINT "AuditLog_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: AuditLog AuditLog_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AuditLog"
    ADD CONSTRAINT "AuditLog_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: AuditLog AuditLog_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AuditLog"
    ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: BankAccount BankAccount_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."BankAccount"
    ADD CONSTRAINT "BankAccount_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: BankTransaction BankTransaction_bankAccountId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."BankTransaction"
    ADD CONSTRAINT "BankTransaction_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES public."BankAccount"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: BankTransaction BankTransaction_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."BankTransaction"
    ADD CONSTRAINT "BankTransaction_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Branch Branch_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Branch"
    ADD CONSTRAINT "Branch_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: CampaignContact CampaignContact_campaignId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CampaignContact"
    ADD CONSTRAINT "CampaignContact_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES public."Campaign"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: CampaignContact CampaignContact_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CampaignContact"
    ADD CONSTRAINT "CampaignContact_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: CampaignContact CampaignContact_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CampaignContact"
    ADD CONSTRAINT "CampaignContact_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Campaign Campaign_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Campaign"
    ADD CONSTRAINT "Campaign_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Campaign Campaign_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Campaign"
    ADD CONSTRAINT "Campaign_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: ChartOfAccount ChartOfAccount_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChartOfAccount"
    ADD CONSTRAINT "ChartOfAccount_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: ChartOfAccount ChartOfAccount_parentId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ChartOfAccount"
    ADD CONSTRAINT "ChartOfAccount_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES public."ChartOfAccount"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: ClientNote ClientNote_authorId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ClientNote"
    ADD CONSTRAINT "ClientNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ClientNote ClientNote_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ClientNote"
    ADD CONSTRAINT "ClientNote_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Client Client_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Client"
    ADD CONSTRAINT "Client_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: CommunicationPolicy CommunicationPolicy_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CommunicationPolicy"
    ADD CONSTRAINT "CommunicationPolicy_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: CommunicationTemplate CommunicationTemplate_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CommunicationTemplate"
    ADD CONSTRAINT "CommunicationTemplate_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Complaint Complaint_assignedToId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Complaint"
    ADD CONSTRAINT "Complaint_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Complaint Complaint_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Complaint"
    ADD CONSTRAINT "Complaint_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Complaint Complaint_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Complaint"
    ADD CONSTRAINT "Complaint_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Complaint Complaint_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Complaint"
    ADD CONSTRAINT "Complaint_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: CreditNoteItem CreditNoteItem_creditNoteId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CreditNoteItem"
    ADD CONSTRAINT "CreditNoteItem_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES public."CreditNote"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: CreditNoteItem CreditNoteItem_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CreditNoteItem"
    ADD CONSTRAINT "CreditNoteItem_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: CreditNote CreditNote_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CreditNote"
    ADD CONSTRAINT "CreditNote_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: CreditNote CreditNote_invoiceId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CreditNote"
    ADD CONSTRAINT "CreditNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES public."Invoice"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: CreditNote CreditNote_itemsReceivedBackById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CreditNote"
    ADD CONSTRAINT "CreditNote_itemsReceivedBackById_fkey" FOREIGN KEY ("itemsReceivedBackById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: CreditNote CreditNote_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CreditNote"
    ADD CONSTRAINT "CreditNote_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: CreditNote CreditNote_saleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."CreditNote"
    ADD CONSTRAINT "CreditNote_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES public."Sale"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: DeliveryNoteItem DeliveryNoteItem_deliveryNoteId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeliveryNoteItem"
    ADD CONSTRAINT "DeliveryNoteItem_deliveryNoteId_fkey" FOREIGN KEY ("deliveryNoteId") REFERENCES public."DeliveryNote"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: DeliveryNoteItem DeliveryNoteItem_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeliveryNoteItem"
    ADD CONSTRAINT "DeliveryNoteItem_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: DeliveryNoteItem DeliveryNoteItem_saleItemId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeliveryNoteItem"
    ADD CONSTRAINT "DeliveryNoteItem_saleItemId_fkey" FOREIGN KEY ("saleItemId") REFERENCES public."SaleItem"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: DeliveryNote DeliveryNote_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeliveryNote"
    ADD CONSTRAINT "DeliveryNote_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: DeliveryNote DeliveryNote_invoiceId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeliveryNote"
    ADD CONSTRAINT "DeliveryNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES public."Invoice"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: DeliveryNote DeliveryNote_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeliveryNote"
    ADD CONSTRAINT "DeliveryNote_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: DeliveryNote DeliveryNote_saleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DeliveryNote"
    ADD CONSTRAINT "DeliveryNote_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES public."Sale"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Department Department_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Department"
    ADD CONSTRAINT "Department_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Device Device_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Device"
    ADD CONSTRAINT "Device_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Device Device_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Device"
    ADD CONSTRAINT "Device_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: DocumentBrandingSettings DocumentBrandingSettings_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."DocumentBrandingSettings"
    ADD CONSTRAINT "DocumentBrandingSettings_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: ExpensePayment ExpensePayment_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ExpensePayment"
    ADD CONSTRAINT "ExpensePayment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ExpensePayment ExpensePayment_expenseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ExpensePayment"
    ADD CONSTRAINT "ExpensePayment_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES public."Expense"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: ExpensePayment ExpensePayment_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ExpensePayment"
    ADD CONSTRAINT "ExpensePayment_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Expense Expense_branchId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Expense"
    ADD CONSTRAINT "Expense_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES public."Branch"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Expense Expense_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Expense"
    ADD CONSTRAINT "Expense_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Expense Expense_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Expense"
    ADD CONSTRAINT "Expense_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Expense Expense_supplierId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Expense"
    ADD CONSTRAINT "Expense_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES public."Supplier"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: FieldVisit FieldVisit_assignedToId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FieldVisit"
    ADD CONSTRAINT "FieldVisit_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: FieldVisit FieldVisit_branchId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FieldVisit"
    ADD CONSTRAINT "FieldVisit_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES public."Branch"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: FieldVisit FieldVisit_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FieldVisit"
    ADD CONSTRAINT "FieldVisit_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: FieldVisit FieldVisit_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FieldVisit"
    ADD CONSTRAINT "FieldVisit_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: FieldVisit FieldVisit_scheduledById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FieldVisit"
    ADD CONSTRAINT "FieldVisit_scheduledById_fkey" FOREIGN KEY ("scheduledById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: GoodsReceivedItem GoodsReceivedItem_grnId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."GoodsReceivedItem"
    ADD CONSTRAINT "GoodsReceivedItem_grnId_fkey" FOREIGN KEY ("grnId") REFERENCES public."GoodsReceived"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: GoodsReceivedItem GoodsReceivedItem_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."GoodsReceivedItem"
    ADD CONSTRAINT "GoodsReceivedItem_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: GoodsReceived GoodsReceived_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."GoodsReceived"
    ADD CONSTRAINT "GoodsReceived_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: GoodsReceived GoodsReceived_locationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."GoodsReceived"
    ADD CONSTRAINT "GoodsReceived_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES public."StockLocation"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: GoodsReceived GoodsReceived_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."GoodsReceived"
    ADD CONSTRAINT "GoodsReceived_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: GoodsReceived GoodsReceived_poId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."GoodsReceived"
    ADD CONSTRAINT "GoodsReceived_poId_fkey" FOREIGN KEY ("poId") REFERENCES public."PurchaseOrder"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: GoodsReceived GoodsReceived_supplierId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."GoodsReceived"
    ADD CONSTRAINT "GoodsReceived_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES public."Supplier"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: InboundMessage InboundMessage_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."InboundMessage"
    ADD CONSTRAINT "InboundMessage_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: InboundMessage InboundMessage_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."InboundMessage"
    ADD CONSTRAINT "InboundMessage_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: InboundMessage InboundMessage_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."InboundMessage"
    ADD CONSTRAINT "InboundMessage_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: InvoiceAttachment InvoiceAttachment_invoiceId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."InvoiceAttachment"
    ADD CONSTRAINT "InvoiceAttachment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES public."Invoice"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: InvoiceAttachment InvoiceAttachment_uploadedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."InvoiceAttachment"
    ADD CONSTRAINT "InvoiceAttachment_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: InvoiceLine InvoiceLine_invoiceId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."InvoiceLine"
    ADD CONSTRAINT "InvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES public."Invoice"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Invoice Invoice_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Invoice"
    ADD CONSTRAINT "Invoice_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Invoice Invoice_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Invoice"
    ADD CONSTRAINT "Invoice_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Invoice Invoice_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Invoice"
    ADD CONSTRAINT "Invoice_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Job Job_assignedToId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Job"
    ADD CONSTRAINT "Job_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Job Job_branchId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Job"
    ADD CONSTRAINT "Job_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES public."Branch"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Job Job_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Job"
    ADD CONSTRAINT "Job_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Job Job_clientPaidById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Job"
    ADD CONSTRAINT "Job_clientPaidById_fkey" FOREIGN KEY ("clientPaidById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Job Job_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Job"
    ADD CONSTRAINT "Job_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Job Job_deviceId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Job"
    ADD CONSTRAINT "Job_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES public."Device"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Job Job_externalPaidById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Job"
    ADD CONSTRAINT "Job_externalPaidById_fkey" FOREIGN KEY ("externalPaidById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Job Job_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Job"
    ADD CONSTRAINT "Job_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: JournalEntry JournalEntry_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."JournalEntry"
    ADD CONSTRAINT "JournalEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: JournalEntry JournalEntry_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."JournalEntry"
    ADD CONSTRAINT "JournalEntry_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: JournalLine JournalLine_accountId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."JournalLine"
    ADD CONSTRAINT "JournalLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES public."ChartOfAccount"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: JournalLine JournalLine_journalEntryId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."JournalLine"
    ADD CONSTRAINT "JournalLine_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES public."JournalEntry"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: LeadActivity LeadActivity_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."LeadActivity"
    ADD CONSTRAINT "LeadActivity_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: LeadActivity LeadActivity_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."LeadActivity"
    ADD CONSTRAINT "LeadActivity_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Lead Lead_assignedToId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Lead"
    ADD CONSTRAINT "Lead_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Lead Lead_branchId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Lead"
    ADD CONSTRAINT "Lead_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES public."Branch"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Lead Lead_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Lead"
    ADD CONSTRAINT "Lead_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Lead Lead_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Lead"
    ADD CONSTRAINT "Lead_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Lead Lead_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Lead"
    ADD CONSTRAINT "Lead_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: NotificationPreferences NotificationPreferences_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."NotificationPreferences"
    ADD CONSTRAINT "NotificationPreferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Notification Notification_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Notification"
    ADD CONSTRAINT "Notification_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Notification Notification_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Notification"
    ADD CONSTRAINT "Notification_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Notification Notification_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Notification"
    ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: OneTimeExternalTechAssignment OneTimeExternalTechAssignment_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OneTimeExternalTechAssignment"
    ADD CONSTRAINT "OneTimeExternalTechAssignment_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: OrgModuleGrant OrgModuleGrant_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OrgModuleGrant"
    ADD CONSTRAINT "OrgModuleGrant_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: OutboundMessage OutboundMessage_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OutboundMessage"
    ADD CONSTRAINT "OutboundMessage_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: OutboundMessage OutboundMessage_invoiceId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OutboundMessage"
    ADD CONSTRAINT "OutboundMessage_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES public."Invoice"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: OutboundMessage OutboundMessage_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OutboundMessage"
    ADD CONSTRAINT "OutboundMessage_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: OutboundMessage OutboundMessage_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OutboundMessage"
    ADD CONSTRAINT "OutboundMessage_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: OutboundMessage OutboundMessage_repairRequestId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OutboundMessage"
    ADD CONSTRAINT "OutboundMessage_repairRequestId_fkey" FOREIGN KEY ("repairRequestId") REFERENCES public."RepairRequest"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: PartLocationStock PartLocationStock_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PartLocationStock"
    ADD CONSTRAINT "PartLocationStock_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PartReservation PartReservation_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PartReservation"
    ADD CONSTRAINT "PartReservation_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PartReservation PartReservation_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PartReservation"
    ADD CONSTRAINT "PartReservation_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: PartReservation PartReservation_reservedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PartReservation"
    ADD CONSTRAINT "PartReservation_reservedById_fkey" FOREIGN KEY ("reservedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: PartStockTransaction PartStockTransaction_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PartStockTransaction"
    ADD CONSTRAINT "PartStockTransaction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: PartStockTransaction PartStockTransaction_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PartStockTransaction"
    ADD CONSTRAINT "PartStockTransaction_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: PartStockTransaction PartStockTransaction_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PartStockTransaction"
    ADD CONSTRAINT "PartStockTransaction_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PartStockTransaction PartStockTransaction_saleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PartStockTransaction"
    ADD CONSTRAINT "PartStockTransaction_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES public."Sale"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Part Part_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Part"
    ADD CONSTRAINT "Part_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PaymentAllocation PaymentAllocation_paymentId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PaymentAllocation"
    ADD CONSTRAINT "PaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES public."Payment"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PaymentReminderSettings PaymentReminderSettings_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PaymentReminderSettings"
    ADD CONSTRAINT "PaymentReminderSettings_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Payment Payment_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Payment"
    ADD CONSTRAINT "Payment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Payment Payment_invoiceId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Payment"
    ADD CONSTRAINT "Payment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES public."Invoice"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Payment Payment_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Payment"
    ADD CONSTRAINT "Payment_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Payment Payment_saleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Payment"
    ADD CONSTRAINT "Payment_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES public."Sale"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Photo Photo_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Photo"
    ADD CONSTRAINT "Photo_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PortalSession PortalSession_portalUserId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PortalSession"
    ADD CONSTRAINT "PortalSession_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES public."PortalUser"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PortalUserClient PortalUserClient_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PortalUserClient"
    ADD CONSTRAINT "PortalUserClient_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PortalUserClient PortalUserClient_portalUserId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PortalUserClient"
    ADD CONSTRAINT "PortalUserClient_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES public."PortalUser"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PortalUser PortalUser_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PortalUser"
    ADD CONSTRAINT "PortalUser_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PortalUser PortalUser_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PortalUser"
    ADD CONSTRAINT "PortalUser_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PosSession PosSession_branchId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PosSession"
    ADD CONSTRAINT "PosSession_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES public."Branch"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: PosSession PosSession_operatorId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PosSession"
    ADD CONSTRAINT "PosSession_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PosSession PosSession_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PosSession"
    ADD CONSTRAINT "PosSession_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: PurchaseOrderItem PurchaseOrderItem_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseOrderItem"
    ADD CONSTRAINT "PurchaseOrderItem_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: PurchaseOrderItem PurchaseOrderItem_poId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseOrderItem"
    ADD CONSTRAINT "PurchaseOrderItem_poId_fkey" FOREIGN KEY ("poId") REFERENCES public."PurchaseOrder"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PurchaseOrder PurchaseOrder_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseOrder"
    ADD CONSTRAINT "PurchaseOrder_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PurchaseOrder PurchaseOrder_supplierId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseOrder"
    ADD CONSTRAINT "PurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES public."Supplier"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: PurchaseRequestItem PurchaseRequestItem_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseRequestItem"
    ADD CONSTRAINT "PurchaseRequestItem_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: PurchaseRequestItem PurchaseRequestItem_requestId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseRequestItem"
    ADD CONSTRAINT "PurchaseRequestItem_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES public."PurchaseRequest"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PurchaseRequest PurchaseRequest_convertedPoId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseRequest"
    ADD CONSTRAINT "PurchaseRequest_convertedPoId_fkey" FOREIGN KEY ("convertedPoId") REFERENCES public."PurchaseOrder"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: PurchaseRequest PurchaseRequest_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseRequest"
    ADD CONSTRAINT "PurchaseRequest_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: PurchaseRequest PurchaseRequest_requestedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseRequest"
    ADD CONSTRAINT "PurchaseRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: PurchaseRequest PurchaseRequest_reviewedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseRequest"
    ADD CONSTRAINT "PurchaseRequest_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: PurchaseRequest PurchaseRequest_supplierId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."PurchaseRequest"
    ADD CONSTRAINT "PurchaseRequest_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES public."Supplier"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: QuotationItem QuotationItem_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."QuotationItem"
    ADD CONSTRAINT "QuotationItem_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: QuotationItem QuotationItem_quotationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."QuotationItem"
    ADD CONSTRAINT "QuotationItem_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES public."Quotation"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Quotation Quotation_approvedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Quotation"
    ADD CONSTRAINT "Quotation_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Quotation Quotation_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Quotation"
    ADD CONSTRAINT "Quotation_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Quotation Quotation_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Quotation"
    ADD CONSTRAINT "Quotation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Quotation Quotation_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Quotation"
    ADD CONSTRAINT "Quotation_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Quotation Quotation_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Quotation"
    ADD CONSTRAINT "Quotation_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Quotation Quotation_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Quotation"
    ADD CONSTRAINT "Quotation_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Receipt Receipt_branchId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Receipt"
    ADD CONSTRAINT "Receipt_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES public."Branch"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Receipt Receipt_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Receipt"
    ADD CONSTRAINT "Receipt_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Receipt Receipt_invoiceId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Receipt"
    ADD CONSTRAINT "Receipt_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES public."Invoice"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Receipt Receipt_issuedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Receipt"
    ADD CONSTRAINT "Receipt_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Receipt Receipt_paymentId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Receipt"
    ADD CONSTRAINT "Receipt_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES public."Payment"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Receipt Receipt_saleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Receipt"
    ADD CONSTRAINT "Receipt_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES public."Sale"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: RecurringExpense RecurringExpense_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringExpense"
    ADD CONSTRAINT "RecurringExpense_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: RecurringExpense RecurringExpense_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringExpense"
    ADD CONSTRAINT "RecurringExpense_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: RecurringExpense RecurringExpense_supplierId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringExpense"
    ADD CONSTRAINT "RecurringExpense_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES public."Supplier"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: RecurringInvoiceItem RecurringInvoiceItem_recurringInvoiceId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringInvoiceItem"
    ADD CONSTRAINT "RecurringInvoiceItem_recurringInvoiceId_fkey" FOREIGN KEY ("recurringInvoiceId") REFERENCES public."RecurringInvoice"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: RecurringInvoice RecurringInvoice_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringInvoice"
    ADD CONSTRAINT "RecurringInvoice_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: RecurringInvoice RecurringInvoice_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringInvoice"
    ADD CONSTRAINT "RecurringInvoice_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: RecurringInvoice RecurringInvoice_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringInvoice"
    ADD CONSTRAINT "RecurringInvoice_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Refund Refund_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Refund"
    ADD CONSTRAINT "Refund_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Refund Refund_creditNoteId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Refund"
    ADD CONSTRAINT "Refund_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES public."CreditNote"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Refund Refund_invoiceId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Refund"
    ADD CONSTRAINT "Refund_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES public."Invoice"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Refund Refund_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Refund"
    ADD CONSTRAINT "Refund_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Refund Refund_saleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Refund"
    ADD CONSTRAINT "Refund_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES public."Sale"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: RepairRequestSequence RepairRequestSequence_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RepairRequestSequence"
    ADD CONSTRAINT "RepairRequestSequence_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: RepairRequest RepairRequest_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RepairRequest"
    ADD CONSTRAINT "RepairRequest_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: SaleItem SaleItem_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SaleItem"
    ADD CONSTRAINT "SaleItem_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: SaleItem SaleItem_saleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SaleItem"
    ADD CONSTRAINT "SaleItem_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES public."Sale"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Sale Sale_branchId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Sale"
    ADD CONSTRAINT "Sale_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES public."Branch"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Sale Sale_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Sale"
    ADD CONSTRAINT "Sale_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Sale Sale_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Sale"
    ADD CONSTRAINT "Sale_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Sale Sale_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Sale"
    ADD CONSTRAINT "Sale_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Sale Sale_posSessionId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Sale"
    ADD CONSTRAINT "Sale_posSessionId_fkey" FOREIGN KEY ("posSessionId") REFERENCES public."PosSession"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: SalesTarget SalesTarget_branchId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SalesTarget"
    ADD CONSTRAINT "SalesTarget_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES public."Branch"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: SalesTarget SalesTarget_departmentId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SalesTarget"
    ADD CONSTRAINT "SalesTarget_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES public."Department"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: SalesTarget SalesTarget_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SalesTarget"
    ADD CONSTRAINT "SalesTarget_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: SalesTarget SalesTarget_setById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SalesTarget"
    ADD CONSTRAINT "SalesTarget_setById_fkey" FOREIGN KEY ("setById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: SalesTarget SalesTarget_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SalesTarget"
    ADD CONSTRAINT "SalesTarget_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Session Session_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Session"
    ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: StockCountItem StockCountItem_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockCountItem"
    ADD CONSTRAINT "StockCountItem_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: StockCountItem StockCountItem_stockCountId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockCountItem"
    ADD CONSTRAINT "StockCountItem_stockCountId_fkey" FOREIGN KEY ("stockCountId") REFERENCES public."StockCount"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: StockCount StockCount_approvedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockCount"
    ADD CONSTRAINT "StockCount_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: StockCount StockCount_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockCount"
    ADD CONSTRAINT "StockCount_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: StockCount StockCount_locationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockCount"
    ADD CONSTRAINT "StockCount_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES public."StockLocation"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: StockCount StockCount_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockCount"
    ADD CONSTRAINT "StockCount_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: StockTransferItem StockTransferItem_partId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockTransferItem"
    ADD CONSTRAINT "StockTransferItem_partId_fkey" FOREIGN KEY ("partId") REFERENCES public."Part"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: StockTransferItem StockTransferItem_transferId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockTransferItem"
    ADD CONSTRAINT "StockTransferItem_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES public."StockTransfer"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: StockTransfer StockTransfer_approvedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockTransfer"
    ADD CONSTRAINT "StockTransfer_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: StockTransfer StockTransfer_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockTransfer"
    ADD CONSTRAINT "StockTransfer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: StockTransfer StockTransfer_dispatchedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockTransfer"
    ADD CONSTRAINT "StockTransfer_dispatchedById_fkey" FOREIGN KEY ("dispatchedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: StockTransfer StockTransfer_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockTransfer"
    ADD CONSTRAINT "StockTransfer_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: StockTransfer StockTransfer_receivedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."StockTransfer"
    ADD CONSTRAINT "StockTransfer_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: SupplierBillItem SupplierBillItem_billId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierBillItem"
    ADD CONSTRAINT "SupplierBillItem_billId_fkey" FOREIGN KEY ("billId") REFERENCES public."SupplierBill"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: SupplierBill SupplierBill_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierBill"
    ADD CONSTRAINT "SupplierBill_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: SupplierBill SupplierBill_grnId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierBill"
    ADD CONSTRAINT "SupplierBill_grnId_fkey" FOREIGN KEY ("grnId") REFERENCES public."GoodsReceived"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: SupplierBill SupplierBill_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierBill"
    ADD CONSTRAINT "SupplierBill_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: SupplierBill SupplierBill_poId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierBill"
    ADD CONSTRAINT "SupplierBill_poId_fkey" FOREIGN KEY ("poId") REFERENCES public."PurchaseOrder"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: SupplierBill SupplierBill_supplierId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierBill"
    ADD CONSTRAINT "SupplierBill_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES public."Supplier"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: SupplierPayment SupplierPayment_billId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierPayment"
    ADD CONSTRAINT "SupplierPayment_billId_fkey" FOREIGN KEY ("billId") REFERENCES public."SupplierBill"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: SupplierPayment SupplierPayment_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierPayment"
    ADD CONSTRAINT "SupplierPayment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: SupplierPayment SupplierPayment_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SupplierPayment"
    ADD CONSTRAINT "SupplierPayment_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Supplier Supplier_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Supplier"
    ADD CONSTRAINT "Supplier_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: TaxRate TaxRate_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TaxRate"
    ADD CONSTRAINT "TaxRate_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: TechnicianPayout TechnicianPayout_jobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TechnicianPayout"
    ADD CONSTRAINT "TechnicianPayout_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: TechnicianPayout TechnicianPayout_recordedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."TechnicianPayout"
    ADD CONSTRAINT "TechnicianPayout_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: UserAccessAudit UserAccessAudit_actorUserId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserAccessAudit"
    ADD CONSTRAINT "UserAccessAudit_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: UserAccessAudit UserAccessAudit_targetUserId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserAccessAudit"
    ADD CONSTRAINT "UserAccessAudit_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: UserGroupMember UserGroupMember_groupId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserGroupMember"
    ADD CONSTRAINT "UserGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES public."UserGroup"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: UserGroupMember UserGroupMember_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserGroupMember"
    ADD CONSTRAINT "UserGroupMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: UserGroupPermission UserGroupPermission_groupId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserGroupPermission"
    ADD CONSTRAINT "UserGroupPermission_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES public."UserGroup"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: UserGroup UserGroup_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserGroup"
    ADD CONSTRAINT "UserGroup_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: UserInvite UserInvite_invitedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserInvite"
    ADD CONSTRAINT "UserInvite_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: UserInvite UserInvite_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserInvite"
    ADD CONSTRAINT "UserInvite_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: UserPermission UserPermission_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."UserPermission"
    ADD CONSTRAINT "UserPermission_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: User User_branchId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."User"
    ADD CONSTRAINT "User_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES public."Branch"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: User User_departmentId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."User"
    ADD CONSTRAINT "User_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES public."Department"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: User User_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."User"
    ADD CONSTRAINT "User_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: WarrantyClaim WarrantyClaim_orgId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WarrantyClaim"
    ADD CONSTRAINT "WarrantyClaim_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: WarrantyClaim WarrantyClaim_originalJobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WarrantyClaim"
    ADD CONSTRAINT "WarrantyClaim_originalJobId_fkey" FOREIGN KEY ("originalJobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: WarrantyClaim WarrantyClaim_warrantyJobId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."WarrantyClaim"
    ADD CONSTRAINT "WarrantyClaim_warrantyJobId_fkey" FOREIGN KEY ("warrantyJobId") REFERENCES public."Job"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- PostgreSQL database dump complete
--

\unrestrict TVxxfzWTEPN9BQIkk8WaGlvdXLbXxmvxfaFf7w7u2tTZT0GYcWjYL87yeXKG1gK

