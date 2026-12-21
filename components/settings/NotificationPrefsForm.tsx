"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import {
  updateNotificationPrefsAction,
  type UpdateNotificationPrefsState,
} from "@/app/(app)/settings/notifications/actions";

type Prefs = {
  notifyStatusChange: boolean;
  notifyApprovalNeeded: boolean;
  notifyJobAssigned: boolean;
  notifyEstimateSubmitted: boolean;
  notifyPaymentReceived: boolean;
  notifyPayoutGenerated: boolean;
  notifyTimelineUpdated: boolean;
  notifyDelayNote: boolean;
  notifyStockAlert: boolean;
  notifyJobCreated: boolean;
  notifyRepairRequest: boolean;
  notifyQuotationStatus: boolean;
  notifyLeadStatus: boolean;
  notifyPurchaseRequest: boolean;
  notifyStockMovement: boolean;
  notifyFieldVisit: boolean;
  notifyCreditNote: boolean;
  notifyMorningSummary: boolean;
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

function Toggle({ name, label, hint, defaultChecked }: { name: keyof Prefs; label: string; hint: string; defaultChecked: boolean }) {
  return (
    <label className="flex items-start gap-2.5 rounded-lg border border-[var(--line)] px-3 py-2">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
      />
      <span className="min-w-0">
        <span className="block text-[0.8125rem] font-medium text-[var(--ink)]">{label}</span>
        <span className="block text-[0.75rem] text-[var(--ink-muted)]">{hint}</span>
      </span>
    </label>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button
      disabled={pending}
      className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:cursor-not-allowed disabled:opacity-70"
    >
      {pending ? "Saving" : "Save my notifications"}
    </button>
  );
}

export function NotificationPrefsForm({ prefs, morningSummary, worker = null }: { prefs: Prefs; morningSummary: boolean; /** A trade's word for its workers; null keeps repair's words. */ worker?: string | null }) {
  const initialState: UpdateNotificationPrefsState = {};
  const [state, formAction] = useActionState(updateNotificationPrefsAction, initialState);

  return (
    <form action={formAction} className="space-y-4">
      {morningSummary ? (
        <div className={cardClass}>
          <p className={cardHead}>Email</p>
          <div className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-2">
            <Toggle name="notifyMorningSummary" label="Morning summary" hint="Yesterday's money and what to chase, at about 7:30 each morning." defaultChecked={prefs.notifyMorningSummary} />
          </div>
        </div>
      ) : null}

      <div className={cardClass}>
        <p className={cardHead}>{worker ? "Jobs" : "Jobs and repairs"}</p>
        <div className="space-y-3 px-4 py-3">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">Only changes what you are told.</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Toggle name="notifyJobCreated" label="New job" hint="When a new job is opened." defaultChecked={prefs.notifyJobCreated} />
            <Toggle name="notifyRepairRequest" label={worker ? "Service request" : "Repair request"} hint={worker ? "When a new online request arrives." : "When a new online repair request arrives."} defaultChecked={prefs.notifyRepairRequest} />
            <Toggle name="notifyStatusChange" label="Job moves on" hint="When a job moves to a new stage." defaultChecked={prefs.notifyStatusChange} />
            <Toggle name="notifyApprovalNeeded" label="Approval needed" hint="When a job needs the client to approve it." defaultChecked={prefs.notifyApprovalNeeded} />
            <Toggle name="notifyJobAssigned" label="Job given to you" hint="When a job is assigned to you." defaultChecked={prefs.notifyJobAssigned} />
            <Toggle name="notifyEstimateSubmitted" label="Estimate sent in" hint={worker ? `When an outside ${worker} sends in an estimate.` : "When a technician sends in an estimate."} defaultChecked={prefs.notifyEstimateSubmitted} />
            <Toggle name="notifyTimelineUpdated" label="Due date changed" hint="When the date a job is expected changes." defaultChecked={prefs.notifyTimelineUpdated} />
            <Toggle name="notifyDelayNote" label="Delay note" hint="When a delay note is added." defaultChecked={prefs.notifyDelayNote} />
            <Toggle name="notifyFieldVisit" label="Field visit" hint="When a field visit is finished." defaultChecked={prefs.notifyFieldVisit} />
          </div>
        </div>
      </div>

      <div className={cardClass}>
        <p className={cardHead}>Money</p>
        <div className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-2">
          <Toggle name="notifyPaymentReceived" label="Payment received" hint="When a client payment is recorded." defaultChecked={prefs.notifyPaymentReceived} />
          <Toggle name="notifyPayoutGenerated" label={worker ? `${worker.charAt(0).toUpperCase()}${worker.slice(1)} paid` : "Technician paid"} hint={worker ? `When a payout to a ${worker} is recorded.` : "When a technician payout is recorded."} defaultChecked={prefs.notifyPayoutGenerated} />
          <Toggle name="notifyQuotationStatus" label="Quotation accepted or rejected" hint="When a quotation is accepted or rejected." defaultChecked={prefs.notifyQuotationStatus} />
          <Toggle name="notifyCreditNote" label="Credit notes and refunds" hint="When a credit note or refund is issued." defaultChecked={prefs.notifyCreditNote} />
        </div>
      </div>

      <div className={cardClass}>
        <p className={cardHead}>Sales</p>
        <div className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-2">
          <Toggle name="notifyLeadStatus" label="Lead won or lost" hint="When a lead is marked won or lost." defaultChecked={prefs.notifyLeadStatus} />
        </div>
      </div>

      <div className={cardClass}>
        <p className={cardHead}>Stock</p>
        <div className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-2">
          <Toggle name="notifyStockAlert" label="Stock low or finished" hint="When a part reaches its reorder level or runs out." defaultChecked={prefs.notifyStockAlert} />
          <Toggle name="notifyStockMovement" label="Stock received, moved or counted" hint="Goods received, transfers finished, stock counts approved." defaultChecked={prefs.notifyStockMovement} />
          <Toggle name="notifyPurchaseRequest" label="Purchase requests" hint="When a purchase request is sent in or approved." defaultChecked={prefs.notifyPurchaseRequest} />
        </div>
      </div>

      {state.error ? <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{state.error}</p> : null}
      {state.success ? <p role="status" className="text-[0.8125rem] text-emerald-700 dark:text-emerald-400">{state.success}</p> : null}

      <SaveButton />
    </form>
  );
}
