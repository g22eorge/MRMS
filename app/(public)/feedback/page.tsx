import type { Metadata } from "next";
import { complaintOpened } from "@/lib/complaint-loop";
import { headers } from "next/headers";
import { isCareDomain } from "@/lib/org";
import { visitorHost } from "@/lib/site-url";
import { redirect } from "next/navigation";
import { clientIpFrom } from "@/lib/client-ip";
import { samePhoneNumber } from "@/lib/phone";
import { checkRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { branchForNewRecord } from "@/lib/branches/scope";
import {
  generateComplaintNumber,
  COMPLAINT_CATEGORY_LABELS,
  COMPLAINT_CATEGORIES,
  COMPLAINT_CHANNEL_WEB,
} from "@/lib/complaints";
import { ComplaintForm, type ComplaintFormState } from "@/components/feedback/ComplaintForm";
import { shownDeviceName } from "@/lib/jobs/device-name";
import type { ComplaintCategory } from "@prisma/client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { robots: { index: false, follow: false } };

const CATEGORIES = COMPLAINT_CATEGORIES as unknown as ComplaintCategory[];

export default async function FeedbackPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const params = await searchParams;
  const ref = typeof params.ref === "string" ? params.ref.trim().toUpperCase() : "";
  const submitted = typeof params.submitted === "string" ? params.submitted : "";

  // Look up job by job number.
  //
  // This page is unauthenticated (see PUBLIC_PATHS in proxy.ts) and `ref` is a
  // plain job number, which is a per-org sequential counter — not a secret.
  // Selecting the client here therefore handed the customer's full name, phone
  // and email to anyone willing to count upwards, for every tenant at once.
  // Only the device is confirmed back now, which is the same thing the public
  // status tracker already shows; the customer types their own contact details,
  // which they know and an enumerator does not.
  let jobInfo: {
    id: string;
    jobNumber: string;
    orgId: string | null;
    brand: string;
    model: string;
  } | null = null;

  if (ref) {
    jobInfo = await prisma.job
      .findFirst({
        where: { jobNumber: ref },
        select: {
          id: true,
          jobNumber: true,
          orgId: true,
          brand: true,
          model: true,
        },
      })
      .catch(() => null);
  }

  // The repairing shop's own name. Before a job is known, the care site names
  // Eagle Info; the shared Duukar site serves every business, so it names none.
  const orgName = jobInfo?.orgId
    ? await prisma.organization
        .findUnique({ where: { id: jobInfo.orgId }, select: { name: true } })
        .then((o) => o?.name?.trim() || null)
        .catch(() => null)
    : null;
  const shopName =
    orgName ?? (isCareDomain(await visitorHost()) ? "Eagle Info Solutions" : "Repair feedback");

  async function submitComplaintAction(_previous: ComplaintFormState, formData: FormData): Promise<ComplaintFormState> {
    "use server";
    const jobNumber = String(formData.get("jobNumber") ?? "")
      .trim()
      .toUpperCase();
    const categoryRaw = String(formData.get("category") ?? "OTHER").trim();
    // A browser sends each line break as two characters; count and keep one.
    const longText = (name: string) => String(formData.get(name) ?? "").replace(/\r\n/g, "\n").trim();
    const description = longText("description");
    const expectedResolution = longText("expectedResolution");
    const clientName = String(formData.get("clientName") ?? "").trim();
    const clientPhone = String(formData.get("clientPhone") ?? "").trim();
    const clientEmail = String(formData.get("clientEmail") ?? "").trim();

    const refuse = (error: string): ComplaintFormState => ({
      error,
      values: { jobNumber, clientName, clientPhone, clientEmail, category: categoryRaw, description, expectedResolution },
    });

    // A public form: a few submissions an hour from one address, and no
    // field longer than a person would type.
    const ip = clientIpFrom(await headers());
    const rl = await checkRateLimit(`feedback:${ip}`, { limit: 5, windowMs: 60 * 60_000 });
    if (!rl.allowed) {
      return refuse("Too many submissions. Please try again later.");
    }
    if (description.length > 4000 || expectedResolution.length > 2000 || clientName.length > 120 || clientPhone.length > 30 || clientEmail.length > 200) {
      return refuse("Your complaint is too long. Please shorten it.");
    }

    if (!jobNumber || !description || !clientName || !clientPhone) {
      return refuse("Please fill in your job number, name, phone number and complaint.");
    }

    const job = await prisma.job.findFirst({
      where: { jobNumber },
      select: { id: true, orgId: true, branchId: true, client: { select: { phone: true } } },
    });

    if (!job || !job.orgId) {
      return refuse("Job number not found. Please check and try again.");
    }

    const category = CATEGORIES.includes(categoryRaw as ComplaintCategory)
      ? (categoryRaw as ComplaintCategory)
      : ("OTHER" as ComplaintCategory);

    const complaintNumber = await generateComplaintNumber(job.orgId);

    // A complaint belongs to its job's branch (ADR-012).
    const branchId = await branchForNewRecord(prisma, job.orgId, null, job.branchId);
    const created = await prisma.complaint.create({
      data: {
        orgId: job.orgId,
        branchId,
        complaintNumber,
        category,
        channel: COMPLAINT_CHANNEL_WEB,
        jobId: job.id,
        clientName,
        clientPhone,
        clientEmail: clientEmail || null,
        description,
        expectedResolution: expectedResolution || null,
      },
      select: { id: true },
    });
    // The acknowledgement goes out only to the job client's own number. Any
    // other number is kept for staff to call back, but gets no message in the
    // shop's name: otherwise a guessed job number would let anyone message anyone.
    await complaintOpened(job.orgId, created.id, { messageClient: samePhoneNumber(clientPhone, job.client?.phone) });

    redirect(`/feedback?submitted=${encodeURIComponent(complaintNumber)}`);
  }

  // Confirmation screen
  if (submitted) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center p-4">
        <div className="w-full max-w-md space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center dark:border-emerald-500/30 dark:bg-emerald-500/10">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/20">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-emerald-600"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
            <p className="text-lg font-bold text-emerald-800 dark:text-emerald-400">
              Complaint Received
            </p>
            <p className="mt-1 text-sm text-emerald-700 dark:text-emerald-300">
              Reference: <span className="mono font-bold">{submitted}</span>
            </p>
            <p className="mt-3 text-sm text-emerald-600 dark:text-emerald-400">
              Someone will contact you.
            </p>
          </div>
          <p className="text-center text-xs text-[var(--ink-muted)]">
            Please keep your reference number for follow-up.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] p-4">
      <div className="mx-auto max-w-lg space-y-4 py-8">
        <div className="text-center">
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">
            {shopName}
          </p>
          <h1 className="mt-1 text-xl font-black text-[var(--ink)]">Submit a Complaint</h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Enter your repair job number to get started.
          </p>
        </div>

        <ComplaintForm
          action={submitComplaintAction}
          jobNumber={ref}
          device={jobInfo ? shownDeviceName(jobInfo.brand, jobInfo.model) || "Device" : null}
          categories={CATEGORIES.map((c) => ({ value: c, label: COMPLAINT_CATEGORY_LABELS[c] }))}
        />
      </div>
    </div>
  );
}
