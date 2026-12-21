"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import type { FieldVisitType } from "@prisma/client";

import { scheduleVisit } from "../actions";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { docNo } from "@/lib/document-number-display";

type User = { id: string; name: string; role: string };
type Job = { id: string; jobNumber: string; brand: string; model: string };

type Props = {
  users: User[];
  jobs: Job[];
  /** Values carried in from a job or pickup request. */
  initial?: {
    jobId?: string;
    type?: FieldVisitType;
    address?: string;
    contactName?: string;
    contactPhone?: string;
    notes?: string;
  };
};

const TYPE_LABELS: Record<FieldVisitType, string> = {
  COLLECTION: "Collection",
  DELIVERY: "Delivery",
  ONSITE_REPAIR: "On-site repair",
  ASSESSMENT: "Assessment",
  FOLLOWUP: "Follow-up",
};

export function ScheduleVisitForm({ users, jobs, initial, onsiteLabel, itemLabel }: Props & { onsiteLabel?: string; itemLabel?: string }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [jobId, setJobId] = useState(initial?.jobId ?? "");
  const [assignedToId, setAssignedToId] = useState("");
  const [type, setType] = useState<FieldVisitType>(initial?.type ?? "ASSESSMENT");
  const [scheduledAt, setScheduledAt] = useState("");
  const [address, setAddress] = useState(initial?.address ?? "");
  const [contactName, setContactName] = useState(initial?.contactName ?? "");
  const [contactPhone, setContactPhone] = useState(initial?.contactPhone ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!assignedToId || !scheduledAt || !address.trim()) {
      setError("Choose who is going, set the date and time, and type the address.");
      return;
    }

    startTransition(async () => {
      try {
        await scheduleVisit({
          jobId: jobId || undefined,
          assignedToId,
          type,
          scheduledAt: new Date(scheduledAt),
          address,
          contactName: contactName || undefined,
          contactPhone: contactPhone || undefined,
          notes: notes || undefined,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong");
      }
    });
  }

  const labelClass = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
  const boxClass = "w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40";
  const star = <span className="text-red-500">*</span>;

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <div role="alert" className="rounded-lg border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="visit-3" className={labelClass}>Kind of visit {star}</label>
          <select id="visit-3"
            value={type}
            onChange={(e) => setType(e.target.value as FieldVisitType)}
            required
            className={boxClass}
          >
            {Object.entries({ ...TYPE_LABELS, ...(onsiteLabel ? { ONSITE_REPAIR: onsiteLabel } : {}) }).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="visit-2" className={labelClass}>Who is going {star}</label>
          <select id="visit-2"
            value={assignedToId}
            onChange={(e) => setAssignedToId(e.target.value)}
            required
            className={boxClass}
          >
            <option value="">Choose a person</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="visit-4" className={labelClass}>Date and time of the visit {star}</label>
          <input id="visit-4"
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            required
            className={`${boxClass} sm:max-w-xs`}
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="visit-5" className={labelClass}>Address to go to {star}</label>
          <input id="visit-5"
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            required
            className={boxClass}
          />
        </div>

        <div>
          <label htmlFor="visit-6" className={labelClass}>Name of the person to ask for</label>
          <input id="visit-6"
            type="text"
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            className={boxClass}
          />
        </div>

        <div>
          <label htmlFor="visit-7" className={labelClass}>Their phone number</label>
          <input id="visit-7"
            type="tel"
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
            className={boxClass}
          />
        </div>
      </div>

      {/* Opened already when a job or a note came in with the link. */}
      <details open={Boolean(initial?.jobId || initial?.notes)} className="rounded-lg border border-[var(--line)] px-3 py-2">
        <summary className="cursor-pointer text-[0.8125rem] font-medium text-[var(--ink-muted)]">More: job and notes</summary>
        <div className="mt-3 space-y-4 pb-1">
          <div>
            <label htmlFor="visit-1" className={labelClass}>Job this visit is for</label>
            <select id="visit-1"
              value={jobId}
              onChange={(e) => setJobId(e.target.value)}
              className={boxClass}
            >
              <option value="">No job</option>
              {jobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {docNo(job.jobNumber)}, {shownDeviceName(job.brand, job.model) || itemLabel || "Device"}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="visit-8" className={labelClass}>Notes for the person going</label>
            <textarea id="visit-8"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className={`${boxClass} resize-none`}
            />
          </div>
        </div>
      </details>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="btn-premium inline-flex items-center rounded-[10px] px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-50"
        >
          {isPending ? "Saving…" : "Schedule visit"}
        </button>
        <Link href="/field" className={buttonClasses("secondary", "md")}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
