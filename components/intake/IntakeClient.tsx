"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import type { RepairRequest, RepairRequestStatus } from "@prisma/client";
import { toast } from "sonner";

import {
  deleteRepairRequestAction,
  listRepairRequestsAction,
  setRepairRequestStatusAction,
  updateRepairRequestDetailsAction,
} from "@/app/(app)/intake/actions";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { StatusBadge as SharedStatusBadge, type BadgeTone } from "@/components/ui/StatusBadge";
import { RowActionsMenu, MenuActionButton, MenuActionLink } from "@/components/shared/RowActionsMenu";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { formatEATMediumDate } from "@/lib/date-eat";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { docNo } from "@/lib/document-number-display";
type IntakeRequest = RepairRequest & { photos: Array<{ id: string }> };

/* ── helpers ── */
const STATUS_META: Record<string, { label: string; tone: BadgeTone }> = {
  PENDING_INTAKE:     { label: "Pending",   tone: "warning" },
  PENDING_FRONT_DESK: { label: "Pending",   tone: "warning" },
  APPROVED:           { label: "Approved",  tone: "accent" },
  REJECTED:           { label: "Rejected",  tone: "neutral" },
  CONVERTED_TO_JOB:   { label: "Converted", tone: "success" },
};

const HANDOVER_LABEL: Record<string, string> = {
  SELF_DROPOFF:              "Drop-off",
  SEND_WITH_DELIVERY_PERSON: "Delivery",
  REQUEST_PICKUP:            "Pickup",
};

const DEVICE_LABEL: Record<string, string> = {
  PHONE_ANDROID: "Android phone",
  PHONE_IPHONE:  "iPhone",
  TABLET:        "Tablet",
  WINDOWS_PC:    "Windows PC or laptop",
  MAC:           "Mac",
  OTHER:         "Other",
};

function fmt(d: Date | string) {
  return formatEATMediumDate(d);
}

/* ── status badge ── */
function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status];
  return <SharedStatusBadge tone={meta?.tone ?? "neutral"}>{meta?.label ?? status}</SharedStatusBadge>;
}

/* ── detail row ── */
function DRow({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div className="flex gap-3 text-sm py-1.5 border-b border-[var(--line)] last:border-0">
      <span className="w-40 shrink-0 text-[var(--ink-muted)] font-medium">{label}</span>
      <span className="text-[var(--ink)] break-words min-w-0">{value}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-6">
      <p className="mb-2 text-[0.8125rem] font-semibold text-[var(--ink)]">{title}</p>
      <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-1">{children}</div>
    </div>
  );
}

const editLabelClass = "block text-[0.8125rem] font-medium text-[var(--ink-muted)]";
const editInputClass =
  "mt-1 block w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

/* ── action button ── */
function ActionBtn({
  label, icon, className, onClick, disabled,
}: {
  label: string; icon: React.ReactNode; className: string;
  onClick: () => void; disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${className}`}
    >
      {icon}{label}
    </button>
  );
}

/* ── drawer ── */
function RequestDrawer({
  req,
  onClose,
  onStatusChange,
  onRequestUpdate,
  canManageIntake,
  isAdmin,
  defaultEditMode,
  canScheduleVisits = false,
}: {
  req: IntakeRequest;
  onClose: () => void;
  onStatusChange: (id: string, status: string) => void;
  onRequestUpdate: (updated: IntakeRequest) => void;
  canManageIntake: boolean;
  isAdmin: boolean;
  defaultEditMode: boolean;
  /** Field visits on: offer "Schedule collection" for pickup requests. */
  canScheduleVisits?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [localStatus, setLocalStatus] = useState(req.requestStatus);
  const [editMode, setEditMode] = useState(defaultEditMode);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const router = useRouter();

  function act(status: string) {
    startTransition(async () => {
      try {
        const res = await setRepairRequestStatusAction({ id: req.id, status: status as RepairRequestStatus });
        if (res && "error" in res && res.error) {
          toast.error(res.error);
          return;
        }
        if (res && "jobId" in res && res.jobId) {
          router.push(`/jobs/${res.jobId}`);
          return;
        }
        if (res && "requestStatus" in res && res.requestStatus) {
          setLocalStatus(res.requestStatus as RepairRequestStatus);
          onStatusChange(req.id, res.requestStatus);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to update request status.");
      }
    });
  }

  function saveEdits(formData: FormData) {
    formData.set("id", req.id);
    startTransition(async () => {
      const res = await updateRepairRequestDetailsAction(formData);
      if (res && "error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      if (res && "success" in res && res.success) {
        onRequestUpdate(res.request);
        setEditMode(false);
        toast.success("Request updated");
      }
    });
  }

  function remove() {
    startTransition(async () => {
      const fd = new FormData();
      fd.set("id", req.id);
      const res = await deleteRepairRequestAction(fd);
      if (res && "error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      if (res && "success" in res && res.success) {
        onStatusChange(req.id, "__deleted__");
        onClose();
        toast.success("Request deleted");
      }
    });
  }

  const isPending   = localStatus === "PENDING_FRONT_DESK" || localStatus === "PENDING_INTAKE";
  const isApproved  = localStatus === "APPROVED";
  const isConverted = localStatus === "CONVERTED_TO_JOB";
  const isRejected  = localStatus === "REJECTED";

  // Portaled: <main> keeps a transform applied via `fade-in`'s
  // `fill-mode: both`, making it the containing block for position:fixed
  // children — backdrop and drawer were confined to the content column.
  // A mounted flag, not `typeof document`, because this component renders
  // unconditionally — the panel stays in the tree so it can slide. Branching on
  // `typeof document` returns null on the server and content on the FIRST client
  // render, which is a hydration mismatch React reports on every page that
  // renders this. The flag makes the first client render match the server (null)
  // and the portal appear on the commit after.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) return null;

  return createPortal(
    <>
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${req.requestNumber}?`}
        description="This repair request will be permanently removed. This cannot be undone."
        confirmLabel="Delete"
        variant="danger"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => { setConfirmDelete(false); remove(); }}
      />
      {/* backdrop */}
      <div className="fixed inset-0 bg-black/30 z-40 backdrop-blur-sm" onClick={onClose} />

      {/* drawer */}
      <div className="fixed right-0 top-0 h-full w-full max-w-lg bg-[var(--panel)] shadow-2xl z-50 flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
        {/* header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--line)] bg-[var(--panel)]">
          <div>
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">Repair request</p>
            <h2 className="text-lg font-bold text-[var(--ink)]">{docNo(req.requestNumber)}</h2>
          </div>
          <div className="flex items-center gap-3">
            <StatusBadge status={localStatus} />
            {canManageIntake ? (
              <button
                type="button"
                onClick={() => setEditMode((v) => !v)}
                className="rounded-lg px-2.5 py-1.5 text-xs font-semibold border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)] hover:border-[var(--accent)]/40 transition-colors"
              >
                {editMode ? "Done" : "Edit"}
              </button>
            ) : null}
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="rounded-lg px-2.5 py-1.5 text-xs font-semibold border border-red-400/30 bg-red-500/10 text-red-700 hover:bg-red-500/20 dark:text-red-400 transition-colors"
              >
                Delete
              </button>
            ) : null}
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)] transition-colors"
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
          </div>
        </div>

        {isConverted && !req.linkedJobId ? (
          <div className="px-6 py-3 border-b border-[var(--line)] bg-[var(--panel-strong)]">
            <p className="text-xs text-[var(--ink)] font-medium">Its job has been deleted.</p>
          </div>
        ) : null}

        {/* converted — open job banner */}
        {isConverted && req.linkedJobId && (
          <div className="px-6 py-3 border-b border-[var(--line)] bg-[var(--panel-strong)] flex items-center justify-between gap-3">
            <p className="text-xs text-[var(--ink)] font-medium">This request was converted to a job.</p>
            <a
              href={`/jobs/${req.linkedJobId}`}
              className="btn-premium inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              Open job
            </a>
          </div>
        )}

        {/* actions bar */}
        {canManageIntake && !isConverted && !isRejected && (
          <div className="px-6 py-3 border-b border-[var(--line)] bg-[var(--panel)] flex items-center gap-2 flex-wrap">
            {isPending && (
              <>
                <ActionBtn
                  label="Approve"
                  disabled={pending}
                  className="btn-premium"
                  onClick={() => act("APPROVED")}
                  icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>}
                />
                <ActionBtn
                  label="Reject"
                  disabled={pending}
                  className="border border-red-400/30 bg-red-500/5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                  onClick={() => act("REJECTED")}
                  icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6L6 18M6 6l12 12"/></svg>}
                />
              </>
            )}
            {isApproved && (
              <ActionBtn
                label="Convert to job"
                disabled={pending}
                className="btn-premium"
                onClick={() => act("CONVERTED_TO_JOB")}
                icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12h14M12 5l7 7-7 7"/></svg>}
              />
            )}
            {pending && (
              <span className="text-xs text-[var(--ink-muted)] ml-1">Saving…</span>
            )}
          </div>
        )}

        {/* body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {editMode && canManageIntake ? (
            <form action={saveEdits} className="mb-6 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 panel-shadow">
              <p className="mb-3 text-[0.8125rem] font-semibold text-[var(--ink)]">Edit request</p>
              <div className="grid grid-cols-1 gap-3">
                <label className={editLabelClass}>
                  Customer name
                  <input name="customerName" defaultValue={req.customerName} className={editInputClass} />
                </label>
                <label className={editLabelClass}>
                  Phone
                  <input name="phone" defaultValue={req.phone} className={editInputClass} />
                </label>
                <label className={editLabelClass}>
                  Email
                  <input name="email" defaultValue={req.email ?? ""} className={editInputClass} />
                </label>
                <label className={editLabelClass}>
                  Brand
                  <input name="brand" defaultValue={req.brand} className={editInputClass} />
                </label>
                <label className={editLabelClass}>
                  Model
                  <input name="model" defaultValue={req.model ?? ""} className={editInputClass} />
                </label>
                <label className={editLabelClass}>
                  Serial number or IMEI
                  <input name="serialNumber" defaultValue={req.serialNumber ?? ""} className={editInputClass} />
                </label>
                <label className={editLabelClass}>
                  What is wrong
                  <textarea name="problemDescription" defaultValue={req.problemDescription} className={editInputClass} rows={4} />
                </label>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <SubmitButton bare disabled={pending}
 className="btn-premium rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-40">
                  Save
                </SubmitButton>
                {pending ? <span className="text-xs text-[var(--ink-muted)]">Saving…</span> : null}
              </div>
            </form>
          ) : null}

          <Section title="Customer">
            <DRow label="Name"              value={req.customerName} />
            <DRow label="Phone"             value={req.phone} />
            <DRow label="Email"             value={req.email} />
            <DRow label="Preferred contact" value={req.preferredContactMethod} />
          </Section>

          <Section title="Device">
            <DRow label="Type"          value={DEVICE_LABEL[req.deviceType] ?? req.deviceType} />
            <DRow label="Brand"         value={req.brand} />
            <DRow label="Model"         value={req.model || "—"} />
            <DRow label="Serial number" value={req.serialNumber} />
          </Section>

          <Section title="Issue">
            <div className="py-2 text-sm text-[var(--ink)] whitespace-pre-wrap">{req.problemDescription}</div>
          </Section>

          {req.photos.length > 0 ? (
            <Section title="Photos">
              <div className="flex flex-wrap gap-2 py-2">
                {req.photos.map((photo, n) => (
                  <a key={photo.id} href={`/api/repair-requests/photos/${photo.id}`} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/repair-requests/photos/${photo.id}`}
                      alt={`Client photo ${n + 1}`}
                      className="h-24 w-24 rounded-lg border border-[var(--line)] object-cover"
                    />
                  </a>
                ))}
              </div>
            </Section>
          ) : null}

          <Section title="Handover">
            <DRow label="Method" value={HANDOVER_LABEL[req.handoverMethod] ?? req.handoverMethod} />
            {req.handoverMethod === "SELF_DROPOFF" && (
              <>
                <DRow label="Preferred date" value={req.preferredDropoffDate} />
                <DRow label="Preferred time" value={req.preferredDropoffTime} />
                <DRow label="Notes"          value={req.dropoffNotes} />
              </>
            )}
            {req.handoverMethod === "SEND_WITH_DELIVERY_PERSON" && (
              <>
                <DRow label="Delivery person"    value={req.deliveryPersonName} />
                <DRow label="Delivery phone"     value={req.deliveryPersonPhone} />
                <DRow label="Courier company"    value={req.deliveryCompany} />
                <DRow label="Dispatch date"      value={req.dispatchDate} />
                <DRow label="Expected arrival"   value={req.expectedArrivalTime} />
                <DRow label="Tracking number"      value={req.deliveryTrackingReference} />
                <DRow label="Who pays delivery" value={req.deliveryFeeResponsibility} />
                <DRow label="Notes"              value={req.deliveryNotes} />
              </>
            )}
            {req.handoverMethod === "REQUEST_PICKUP" && (
              <>
                <DRow label="Address"        value={req.pickupAddress} />
                <DRow label="Landmark"       value={req.pickupLandmark} />
                <DRow label="Preferred date" value={req.preferredPickupDate} />
                <DRow label="Preferred time" value={req.preferredPickupTime} />
                <DRow label="Other contact"  value={req.alternateContactPerson} />
                <DRow label="Other phone"    value={req.alternateContactPhone} />
                <DRow label="Pickup notes"   value={req.pickupNotes} />
                {/* Book the collection with what the client already gave, so
                    Operations do not retype it; linked to the job once converted. */}
                {canScheduleVisits ? (
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    {req.handoverStatus === "COMPLETED" ? (
                      <span className="text-[0.8125rem] font-semibold text-emerald-700 dark:text-emerald-400">Device collected</span>
                    ) : (
                      <a
                        href={`/field/new?${new URLSearchParams({
                          type: "COLLECTION",
                          address: [req.pickupAddress, req.pickupLandmark].filter(Boolean).join(", "),
                          contactName: req.alternateContactPerson || req.customerName,
                          contactPhone: req.alternateContactPhone || req.phone,
                          notes: [
                            `Pickup request ${req.requestNumber}`,
                            [req.preferredPickupDate, req.preferredPickupTime].filter(Boolean).join(" "),
                            req.pickupNotes,
                          ].filter(Boolean).join(". "),
                          ...(req.linkedJobId ? { jobId: req.linkedJobId } : {}),
                        }).toString()}`}
                        className="btn-premium rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold"
                      >
                        Schedule collection
                      </a>
                    )}
                    {!req.linkedJobId && !isConverted && req.handoverStatus !== "COMPLETED" ? (
                      <span className="text-[0.75rem] text-[var(--ink-muted)]">Convert to a job first to link the visit to it.</span>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </Section>

          <Section title="Request">
            <DRow label="Submitted" value={fmt(req.createdAt)} />
            <DRow label="Number" value={req.requestNumber} />
          </Section>
        </div>
      </div>
    </>,
    document.body,
  );
}

/* ── inline row actions (table + card) ── */
function RowActions({
  req,
  onStatusChange,
  onEdit,
  onDelete,
  canManageIntake,
  isAdmin,
}: {
  req: IntakeRequest;
  onStatusChange: (id: string, status: string) => void;
  onEdit: () => void;
  onDelete: () => void;
  canManageIntake: boolean;
  isAdmin: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function act(status: string, e?: React.MouseEvent) {
    e?.stopPropagation();
    startTransition(async () => {
      try {
        const res = await setRepairRequestStatusAction({ id: req.id, status: status as RepairRequestStatus });
        if (res && "error" in res && res.error) {
          toast.error(res.error);
          return;
        }
        if (res && "jobId" in res && res.jobId) {
          router.push(`/jobs/${res.jobId}`);
          return;
        }
        if (res && "requestStatus" in res && res.requestStatus) {
          onStatusChange(req.id, res.requestStatus);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to update request status.");
      }
    });
  }

  const isPending = req.requestStatus === "PENDING_FRONT_DESK" || req.requestStatus === "PENDING_INTAKE";
  const isApproved = req.requestStatus === "APPROVED";
  const jobHref = req.requestStatus === "CONVERTED_TO_JOB" && req.linkedJobId ? `/jobs/${req.linkedJobId}` : null;
  const hasMenu = canManageIntake || isAdmin;
  // Menu buttons are type="submit"; a client form action runs the handler.
  const run = (fn: () => void) => () => {
    document.dispatchEvent(new Event("row-menu:close-all"));
    fn();
  };

  return (
    <div className="flex items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
      {canManageIntake && isPending ? (
        <button
          type="button"
          disabled={pending}
          onClick={(e) => act("APPROVED", e)}
          className="text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline disabled:opacity-40"
        >
          Approve
        </button>
      ) : canManageIntake && isApproved ? (
        <button
          type="button"
          disabled={pending}
          onClick={(e) => act("CONVERTED_TO_JOB", e)}
          className="text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline disabled:opacity-40"
        >
          Convert to job
        </button>
      ) : null}
      {hasMenu || jobHref ? (
        <RowActionsMenu label={`Actions for ${req.requestNumber}`}>
          <div className="p-1">
            {jobHref ? <MenuActionLink href={jobHref} icon="open">Open job</MenuActionLink> : null}
            {canManageIntake && isPending ? (
              <form action={run(() => act("REJECTED"))}>
                <MenuActionButton icon="close" tone="danger">Reject</MenuActionButton>
              </form>
            ) : null}
            {canManageIntake ? (
              <form action={run(onEdit)}>
                <MenuActionButton icon="edit">Edit details</MenuActionButton>
              </form>
            ) : null}
            {isAdmin ? (
              <form action={run(onDelete)} className="mt-1 border-t border-[var(--line)] pt-1">
                <MenuActionButton icon="delete" tone="danger">Delete request</MenuActionButton>
              </form>
            ) : null}
          </div>
        </RowActionsMenu>
      ) : null}
    </div>
  );
}

/* ── mobile card — Jobs flat-row pattern ── */
function MobileCard({
  req,
  onSelect,
}: {
  req: IntakeRequest;
  onStatusChange: (id: string, status: string) => void;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  canManageIntake: boolean;
  isAdmin: boolean;
}) {
  const device = shownDeviceName(req.brand, req.model) || (DEVICE_LABEL[req.deviceType] ?? req.deviceType);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => e.key === "Enter" && onSelect()}
      className="cursor-pointer bg-[var(--panel)] transition-colors hover:bg-[var(--panel-strong)]/40 active:bg-[var(--panel-strong)]/55"
    >
      <div className="px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate font-semibold text-[var(--ink)]">{req.customerName}</p>
          <StatusBadge status={req.requestStatus} />
        </div>
        <div className="mt-0.5 flex items-center gap-x-2 text-[0.8125rem] text-[var(--ink-muted)]">
          <span className="truncate">{device}</span>
          <span className="mono shrink-0">{docNo(req.requestNumber)}</span>
          <span className="shrink-0">{fmt(req.createdAt)}</span>
        </div>
      </div>
    </div>
  );
}

/* eslint-disable @typescript-eslint/no-unused-vars */
/* ── main ── */
export function IntakeClient({
  initialRequests,
  pending,
  canManageIntake,
  isAdmin,
  canScheduleVisits = false,
  openRequest = null,
  tradeBusiness = false,
}: {
  initialRequests: IntakeRequest[];
  /** Opened straight away: the request an alert linked to. */
  openRequest?: IntakeRequest | null;
  pending: number;
  canManageIntake: boolean;
  isAdmin: boolean;
  canScheduleVisits?: boolean;
  /** A business in another trade: its requests are service requests, not repairs. */
  tradeBusiness?: boolean;
}) {
  const [requests, setRequests] = useState(initialRequests);
  const [selected, setSelected]   = useState<IntakeRequest | null>(openRequest);
  const [filter, setFilter]       = useState<string>("ALL");
  const [query, setQuery]         = useState("");
  const [loading, startLoading] = useTransition();
  const [drawerMode, setDrawerMode] = useState<"view" | "edit">("view");
  const [pendingDelete, setPendingDelete] = useState<IntakeRequest | null>(null);

  function handleStatusChange(id: string, status: string) {
    if (status === "__deleted__") {
      setRequests((prev) => prev.filter((r) => r.id !== id));
      if (selected?.id === id) setSelected(null);
      return;
    }
    const s = status as RepairRequestStatus;
    setRequests((prev) =>
      prev.map((r) => (r.id === id ? { ...r, requestStatus: s } : r))
    );
    if (selected?.id === id) {
      setSelected((prev) => prev ? { ...prev, requestStatus: s } : null);
    }
  }

  function handleRequestUpdate(updated: IntakeRequest) {
    setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    if (selected?.id === updated.id) setSelected(updated);
  }

  function deleteRequest(req: IntakeRequest) {
    startLoading(async () => {
      const fd = new FormData();
      fd.set("id", req.id);
      const res = await deleteRepairRequestAction(fd);
      if (res && "error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      if (res && "success" in res && res.success) {
        handleStatusChange(req.id, "__deleted__");
        toast.success("Request deleted");
      }
    });
  }

  function refresh() {
    startLoading(async () => {
      const res = await listRepairRequestsAction({ take: 200 });
      if (res && "error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      if (res && "success" in res && res.success) {
        setRequests(res.requests);
        toast.success("Intake refreshed");
      }
    });
  }

  const counts = requests.reduce<Record<string, number>>((acc, r) => {
    acc[r.requestStatus] = (acc[r.requestStatus] ?? 0) + 1;
    return acc;
  }, {});

  const byStatus =
    filter === "ALL"
      ? requests
      : filter === "PENDING_FRONT_DESK"
        // "Pending" also covers the deprecated PENDING_INTAKE status, so legacy
        // requests aren't orphaned now that the separate Legacy tab is gone.
        ? requests.filter((r) => r.requestStatus === "PENDING_FRONT_DESK" || r.requestStatus === "PENDING_INTAKE")
        : requests.filter((r) => r.requestStatus === filter);
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? byStatus.filter((r) =>
        [r.requestNumber, r.customerName, r.phone, r.email, r.brand, r.model, r.serialNumber, r.problemDescription]
          .some((v) => v?.toLowerCase().includes(needle)),
      )
    : byStatus;

  const tabs = [
    { key: "ALL",              label: "All" },
    { key: "PENDING_FRONT_DESK",   label: "Pending" },
    { key: "APPROVED",         label: "Approved" },
    { key: "REJECTED",         label: "Rejected" },
    { key: "CONVERTED_TO_JOB", label: "Converted" },
  ];

  const pendingCount = (counts["PENDING_FRONT_DESK"] ?? 0) + (counts["PENDING_INTAKE"] ?? 0);

  return (
    <div className="calm-scope">
      <ConfirmDialog
        open={pendingDelete !== null}
        title={`Delete ${pendingDelete?.requestNumber ?? "request"}?`}
        description={tradeBusiness ? "This request will be permanently removed. This cannot be undone." : "This repair request will be permanently removed. This cannot be undone."}
        confirmLabel="Delete"
        variant="danger"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) deleteRequest(pendingDelete);
          setPendingDelete(null);
        }}
      />
      {/* Toolbar: search, refresh on the right, then underline status tabs. */}
      <div className="mb-4 overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
        <div className="flex items-center gap-2 px-3 pt-3">
          <div className="relative w-full max-w-sm">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search requests"
              placeholder={tradeBusiness ? "Search name, phone or request" : "Search name, phone or device"}
              className="h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.8125rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
            />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {pendingCount > 0 ? (
              <span className="hidden text-[0.75rem] text-amber-700 dark:text-amber-400 sm:inline">
                {pendingCount} waiting for review
              </span>
            ) : null}
            <button
              type="button"
              onClick={refresh}
              disabled={loading}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--panel)] text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-40"
              aria-label="Refresh requests"
              title="Refresh"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <polyline points="21 3 21 9 15 9" />
              </svg>
            </button>
          </div>
        </div>
        <nav aria-label="Filter by status" className="mt-2 flex items-center gap-x-0.5 overflow-x-auto border-b border-[var(--line)] px-2 [scrollbar-width:none]">
          {tabs.map((tab) => {
            const count = tab.key === "ALL" ? requests.length : tab.key === "PENDING_FRONT_DESK" ? pendingCount : (counts[tab.key] ?? 0);
            const active = filter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                aria-pressed={active}
                className={`relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
                  active
                    ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {tab.label}
                {count > 0 ? (
                  <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"}`}>
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      <DataTable
        rows={filtered}
        getRowKey={(req) => req.id}
        empty={needle ? "No requests match that search." : filter === "ALL" ? (tradeBusiness ? "No requests yet. Requests sent from your website form appear here." : "No repair requests yet. Requests sent from your website form appear here.") : "No requests in this category."}
        onRowClick={(req) => { setDrawerMode("view"); setSelected(req); }}
        rowClassName={() => "group cursor-pointer"}
        renderMobileCard={(req) => (
          <MobileCard
            req={req}
            onStatusChange={handleStatusChange}
            onSelect={() => {
              setDrawerMode("view");
              setSelected(req);
            }}
            onEdit={() => {
              setDrawerMode("edit");
              setSelected(req);
            }}
            onDelete={() => setPendingDelete(req)}
            canManageIntake={canManageIntake}
            isAdmin={isAdmin}
          />
        )}
        columns={[
          {
            key: "customer",
            header: tradeBusiness ? "Client and request" : "Client and device",
            cell: (req) => (
              <div className="min-w-0 max-w-[22rem] lg:max-w-[16rem] xl:max-w-[18rem] 2xl:max-w-[22rem]">
                <div className="truncate font-semibold text-[var(--ink)]">{req.customerName}</div>
                <div className="truncate text-[0.75rem] text-[var(--ink-muted)]">
                  {shownDeviceName(req.brand, req.model) || (DEVICE_LABEL[req.deviceType] ?? req.deviceType)}
                </div>
              </div>
            ),
          },
          {
            key: "request",
            header: "Request",
            className: "whitespace-nowrap",
            cell: (req) => (
              <>
                <p className="mono text-[var(--ink)]">{docNo(req.requestNumber)}</p>
                {req.phone ? <p className="text-[0.75rem] text-[var(--ink-muted)]">{req.phone}</p> : null}
              </>
            ),
          },
          {
            key: "issue",
            header: "Problem",
            // Widths step with the screen so the row's action is never pushed
            // off the right edge beside the side menu.
            headerClassName: "hidden md:table-cell lg:hidden xl:table-cell",
            className: "hidden md:table-cell lg:hidden xl:table-cell",
            cell: (req) => (
              <div className="max-w-[18rem] xl:max-w-[13rem] 2xl:max-w-[18rem] truncate text-[0.8125rem] text-[var(--ink-muted)]">{req.problemDescription || "—"}</div>
            ),
          },
          {
            key: "handover",
            header: "Handover",
            headerClassName: "hidden 2xl:table-cell",
            className: "hidden whitespace-nowrap 2xl:table-cell",
            cell: (req) => (
              <span className="text-[0.75rem] text-[var(--ink-muted)]">{HANDOVER_LABEL[req.handoverMethod] ?? req.handoverMethod}</span>
            ),
          },
          {
            key: "status",
            header: "Status",
            className: "whitespace-nowrap",
            cell: (req) => <StatusBadge status={req.requestStatus} />,
          },
          {
            key: "date",
            header: "Received",
            headerClassName: "hidden lg:table-cell",
            className: "hidden whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)] lg:table-cell",
            cell: (req) => fmt(req.createdAt),
          },
          {
            key: "actions",
            header: "",
            align: "right",
            headerClassName: "hidden lg:table-cell",
            className: "hidden whitespace-nowrap lg:table-cell",
            cell: (req) => (
              <RowActions
                req={req}
                onStatusChange={handleStatusChange}
                onEdit={() => {
                  setDrawerMode("edit");
                  setSelected(req);
                }}
                onDelete={() => setPendingDelete(req)}
                canManageIntake={canManageIntake}
                isAdmin={isAdmin}
              />
            ),
          },
        ]}
      />

      {selected && (
        <RequestDrawer
          req={selected}
          onClose={() => setSelected(null)}
          onStatusChange={handleStatusChange}
          onRequestUpdate={handleRequestUpdate}
          canManageIntake={canManageIntake}
          isAdmin={isAdmin}
          defaultEditMode={drawerMode === "edit"}
          canScheduleVisits={canScheduleVisits}
        />
      )}
    </div>
  );
}
