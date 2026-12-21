"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { updateJobEditAction } from "@/app/(app)/jobs/[id]/edit/actions";
import { DEVICE_TYPES, SERVICE_TYPES } from "@/lib/jobs/intake-options";
import { docNo } from "@/lib/document-number-display";

/** One of a trade's intake questions, as New job asks it. */
function TradeAnswer({ field, value }: { field: NonNullable<NonNullable<EditJobFormProps["trade"]>["fields"]>[number]; value: string }) {
  const name = `answer_${field.key}`;
  const label = (
    <span className={labelCls}>
      {field.label} {field.required ? <span aria-hidden="true">*</span> : null}
    </span>
  );
  if (field.type === "select" && field.options) {
    return (
      <label className="block">
        {label}
        <select name={name} defaultValue={value} required={field.required} className={inputCls}>
          <option value="">Choose</option>
          {field.options.map((o) => <option key={o} value={o}>{o}</option>)}
          {value && !field.options.includes(value) ? <option value={value}>{value}</option> : null}
        </select>
      </label>
    );
  }
  if (field.type === "yesno") {
    return (
      <label className="block">
        {label}
        <select name={name} defaultValue={value} required={field.required} className={inputCls}>
          <option value="">Choose</option>
          <option value="Yes">Yes</option>
          <option value="No">No</option>
        </select>
      </label>
    );
  }
  return (
    <label className="block">
      {label}
      <input
        name={name}
        type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
        defaultValue={value}
        required={field.required}
        className={inputCls}
      />
    </label>
  );
}

type EditJobFormProps = {
  job: {
    id: string;
    jobNumber: string;
    deviceType: string;
    brand: string;
    model: string;
    serialOrImei: string | null;
    accessories: string | null;
    physicalNotes: string | null;
    serviceType: string;
    softwareLicenseAttested: boolean;
    technicianNotes: string | null;
    issueDescription: string;
  };
  returnTo: string;
  /**
   * A business in another trade (lib/trades): the device form's boxes in its
   * own words, and no device or service type to pick.
   */
  trade?: {
    item: string;
    Worker: string;
    identifierLabel?: string;
    /** The trade's own intake questions and this job's answers. */
    fields?: readonly { key: string; label: string; type: string; options?: readonly string[]; required?: boolean }[];
    answers?: Record<string, string>;
  } | null;
};

// The same names and boxes as New job (design review AA4h).
const labelCls = "mb-1 block text-xs font-medium text-[var(--ink-muted)]";
const inputCls = "w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

export function EditJobForm({ job, returnTo, trade = null }: EditJobFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [serviceType, setServiceType] = useState(job.serviceType || "HARDWARE");
  const needsLicence = serviceType !== "HARDWARE" && !job.softwareLicenseAttested;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-[var(--ink)]">{docNo(job.jobNumber)}</h1>
      <form
        action={(formData) => {
          startTransition(async () => {
            const res = await updateJobEditAction(formData);
            if (res.error) {
              toast.error(res.error);
              return;
            }

            if (!res.redirectTo) {
              toast.error("Could not determine redirect path");
              return;
            }

            toast.success("Job updated");
            router.push(res.redirectTo);
            router.refresh();
          });
        }}
        className="grid gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 panel-shadow md:grid-cols-2"
      >
        <input type="hidden" name="id" value={job.id} />
        <input type="hidden" name="returnTo" value={returnTo} />

        {trade ? (
          <>
            <input type="hidden" name="deviceType" value={job.deviceType} />
            <input type="hidden" name="serviceType" value={serviceType} />
          </>
        ) : (
        <>
        <label className="block">
          <span className={labelCls}>Device type <span aria-hidden="true">*</span></span>
          <select name="deviceType" defaultValue={job.deviceType} required className={inputCls}>
            {DEVICE_TYPES.map((type) => (
              <option key={type.value} value={type.value}>{type.label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={labelCls}>Service type</span>
          <select name="serviceType" value={serviceType} onChange={(e) => setServiceType(e.target.value)} className={inputCls}>
            {SERVICE_TYPES.map((type) => (
              <option key={type.value} value={type.value}>{type.label}</option>
            ))}
          </select>
        </label>
        </>
        )}
        {trade?.fields && trade.fields.length > 0 ? (
          <>
            <input type="hidden" name="accessories" value={job.accessories ?? ""} />
            <input type="hidden" name="physicalNotes" value={job.physicalNotes ?? ""} />
            {trade.fields.map((field) => (
              <TradeAnswer key={field.key} field={field} value={trade.answers?.[field.key] ?? ""} />
            ))}
          </>
        ) : (
        <>
        <label className="block">
          <span className={labelCls}>{trade ? `Kind of ${trade.item}` : "Brand"} <span aria-hidden="true">*</span></span>
          <input name="brand" defaultValue={job.brand} required className={inputCls} />
        </label>
        <label className="block">
          <span className={labelCls}>{trade ? "Name or description" : "Model"} <span aria-hidden="true">*</span></span>
          <input name="model" defaultValue={job.model} required className={inputCls} />
        </label>
        <label className="block md:col-span-2">
          <span className={labelCls}>{trade ? (trade.identifierLabel ?? "Serial or reference number") : "Serial number or IMEI"}</span>
          <input name="serialOrImei" defaultValue={job.serialOrImei ?? ""} className={inputCls} />
        </label>
        <label className="block md:col-span-2">
          <span className={labelCls}>{trade ? "What was left with it" : "What came with it (charger, case, SIM)"}</span>
          <textarea name="accessories" defaultValue={job.accessories ?? ""} className={inputCls} />
        </label>
        <label className="block md:col-span-2">
          <span className={labelCls}>Condition on arrival (scratches, cracks, dents)</span>
          <textarea name="physicalNotes" defaultValue={job.physicalNotes ?? ""} className={inputCls} />
        </label>
        </>
        )}
        <label className="block md:col-span-2">
          <span className={labelCls}>{trade ? "What the client asked for" : "The problem, in the client\u2019s own words"} <span aria-hidden="true">*</span></span>
          <textarea name="issueDescription" defaultValue={job.issueDescription} required minLength={5} className={`min-h-24 ${inputCls}`} />
        </label>
        <label className="block md:col-span-2">
          <span className={labelCls}>{trade ? `${trade.Worker} notes` : "Technician notes"}</span>
          <textarea name="technicianNotes" defaultValue={job.technicianNotes ?? ""} className={inputCls} />
        </label>
        {needsLicence && !trade ? (
          <label className="flex items-start gap-2 text-sm text-[var(--ink)] md:col-span-2">
            <input type="checkbox" name="softwareLicenseAttested" value="true" required className="mt-0.5" />
            The client has a licence for any paid software they want.
          </label>
        ) : null}
        <div className="flex gap-2 md:col-span-2">
          <button disabled={isPending} className="btn-premium rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-60">
            {isPending ? "Saving…" : "Save"}
          </button>
          <Link href={returnTo} className="btn-premium-secondary rounded-lg px-4 py-2 text-sm">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
