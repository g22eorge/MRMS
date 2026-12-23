// Reads the live session and org-scoped rows, so never prerendered.
export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { PrintReportButton } from "@/components/reports/PrintReportButton";
import { SendClaimPackForm } from "@/components/trades/SendClaimPackForm";
import { branchWhere } from "@/lib/branches/scope";
import { clientDisplayName } from "@/lib/client-name";
import { formatMoney } from "@/lib/currency";
import { formatEATDocDate } from "@/lib/date-eat";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { recordId } from "@/lib/routing/record-ref";
import { readInsurerApproval } from "@/lib/trades/insurer";
import { intakeAnswerRows } from "@/lib/trades/intake";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { tradeWorkspace } from "@/lib/trades/workspace";

/**
 * The claim pack a garage sends an insurer for an insurance job: the vehicle
 * as it was booked in, the assessment, the quotation with its lines, the
 * photos marked for the client, and the insurer's answer once recorded. One
 * page, printed or saved as PDF from the browser.
 */
export default async function ClaimPackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: ref } = await params;
  const { user, orgId, org } = await requireOrgSession();
  const id = await recordId("job", ref, orgId);
  const trade = await loadOrgTrade(orgId);
  const workspace = trade.stages ? tradeWorkspace(trade.template.key) : null;
  if (!workspace?.insurerApproval) notFound();
  if (!can.viewFinancials(user)) redirect(`/jobs/${id}`);

  const job = await prisma.job.findFirst({
    where: { id, orgId, ...branchWhere(user) },
    select: {
      id: true, jobNumber: true, receivedAt: true, intakeDetails: true, issueDescription: true, physicalNotes: true, diagnosisNotes: true, recommendedRepair: true,
      client: { select: { fullName: true, organization: true, phone: true } },
      photos: { where: { visibility: "CLIENT" }, select: { id: true, label: true }, orderBy: { uploadedAt: "asc" } },
    },
  });
  if (!job) notFound();

  const quotation = await prisma.quotation.findFirst({
    where: { orgId, jobId: job.id, status: { in: ["SENT", "ACCEPTED", "DRAFT"] } },
    orderBy: { createdAt: "desc" },
    select: {
      quoteNumber: true, currency: true, subtotal: true, discountAmount: true, vatAmount: true, taxLabel: true, totalAmount: true, issueDate: true, createdAt: true,
      items: { select: { id: true, description: true, quantity: true, unitPrice: true, lineTotal: true }, orderBy: { createdAt: "asc" } },
    },
  });

  const answers = (job.intakeDetails ?? {}) as Record<string, unknown>;
  const rows = intakeAnswerRows(trade.template.intakeFields, job.intakeDetails);
  const approval = readInsurerApproval(job.intakeDetails);
  const insurer = approval?.insurer ?? (String(answers.insurer ?? "").trim() || null);
  const claimNumber = String(answers.claimNumber ?? "").trim() || approval?.reference || null;
  const money = (v: unknown) => formatMoney(Number(v ?? 0), quotation?.currency ?? org.baseCurrency);
  const section = "rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4";
  const head = "text-[0.8125rem] font-bold text-[var(--ink)]";

  return (
    <div className="print-area mx-auto max-w-3xl space-y-4">
      <div className="no-print flex flex-wrap items-center gap-2">
        <Link href={`/jobs/${job.id}`} className="text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">Back to {job.jobNumber}</Link>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SendClaimPackForm jobId={job.id} />
          <PrintReportButton label="Print or save as PDF" />
        </div>
      </div>

      <div>
        <p className="text-lg font-bold text-[var(--ink)]">Insurance claim pack</p>
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          {org.name} · Job {job.jobNumber} · Booked in {formatEATDocDate(job.receivedAt)}
        </p>
      </div>

      <div className={section}>
        <p className={head}>Claim</p>
        <dl className="mt-2 grid grid-cols-[10rem_1fr] gap-x-3 gap-y-1 text-[0.8125rem]">
          <dt className="text-[var(--ink-muted)]">Insurer</dt><dd className="text-[var(--ink)]">{insurer ?? "Not given"}</dd>
          <dt className="text-[var(--ink-muted)]">Claim number</dt><dd className="text-[var(--ink)]">{claimNumber ?? "Not given"}</dd>
          <dt className="text-[var(--ink-muted)]">Vehicle owner</dt><dd className="text-[var(--ink)]">{clientDisplayName(job.client)}{job.client?.phone ? `, ${job.client.phone}` : ""}</dd>
          <dt className="text-[var(--ink-muted)]">Insurer&apos;s approval</dt>
          <dd className="text-[var(--ink)]">
            {approval
              ? `Approved, reference ${approval.reference}${approval.amount !== null ? `, for ${formatMoney(approval.amount, org.baseCurrency)}` : ""}, on ${formatEATDocDate(new Date(approval.at))}`
              : "Waiting for the insurer"}
          </dd>
        </dl>
      </div>

      <div className={section}>
        <p className={head}>Vehicle</p>
        <dl className="mt-2 grid grid-cols-[10rem_1fr] gap-x-3 gap-y-1 text-[0.8125rem]">
          {rows.filter((r) => r.label !== "Insurer" && r.label !== "Claim number").map((r) => (
            <div key={r.label} className="contents">
              <dt className="text-[var(--ink-muted)]">{r.label}</dt><dd className="text-[var(--ink)]">{r.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className={section}>
        <p className={head}>Assessment</p>
        {job.issueDescription ? <p className="mt-2 text-[0.8125rem] text-[var(--ink)]"><span className="text-[var(--ink-muted)]">Reported: </span>{job.issueDescription}</p> : null}
        {job.physicalNotes ? <p className="mt-1 text-[0.8125rem] text-[var(--ink)]"><span className="text-[var(--ink-muted)]">Condition when booked in: </span>{job.physicalNotes}</p> : null}
        <p className="mt-1 whitespace-pre-line text-[0.8125rem] text-[var(--ink)]">{job.diagnosisNotes?.trim() || "No assessment notes yet."}</p>
        {job.recommendedRepair?.trim() ? <p className="mt-1 whitespace-pre-line text-[0.8125rem] text-[var(--ink)]"><span className="text-[var(--ink-muted)]">Recommended repair: </span>{job.recommendedRepair}</p> : null}
      </div>

      <div className={section}>
        <p className={head}>{quotation ? `Quotation ${quotation.quoteNumber}` : "Quotation"}</p>
        {quotation ? (
          <table className="mt-2 w-full text-[0.8125rem]">
            <thead>
              <tr className="text-left text-[var(--ink-muted)]">
                <th className="py-1 font-semibold">Work and parts</th>
                <th className="py-1 text-right font-semibold">Qty</th>
                <th className="py-1 text-right font-semibold">Price</th>
                <th className="py-1 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {quotation.items.map((item) => (
                <tr key={item.id} className="border-t border-[var(--line)] text-[var(--ink)]">
                  <td className="py-1">{item.description}</td>
                  <td className="py-1 text-right tabular-nums">{item.quantity}</td>
                  <td className="py-1 text-right tabular-nums">{money(item.unitPrice)}</td>
                  <td className="py-1 text-right tabular-nums">{money(item.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="text-[var(--ink)]">
              {Number(quotation.discountAmount) > 0 ? (
                <tr><td colSpan={3} className="pt-2 text-right">Discount</td><td className="pt-2 text-right tabular-nums">{money(quotation.discountAmount)}</td></tr>
              ) : null}
              {Number(quotation.vatAmount) > 0 ? (
                <tr><td colSpan={3} className="text-right">{quotation.taxLabel ?? "VAT"}</td><td className="text-right tabular-nums">{money(quotation.vatAmount)}</td></tr>
              ) : null}
              <tr className="font-bold"><td colSpan={3} className="pt-1 text-right">Total</td><td className="pt-1 text-right tabular-nums">{money(quotation.totalAmount)}</td></tr>
            </tfoot>
          </table>
        ) : (
          <p className="mt-2 text-[0.8125rem] text-[var(--ink-muted)]">No quotation on this job yet. Make one from the job, then open this pack again.</p>
        )}
      </div>

      <div className={section}>
        <p className={head}>Photos</p>
        {job.photos.length ? (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {job.photos.map((photo) => (
              <figure key={photo.id} className="break-inside-avoid">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/photos/${photo.id}`} alt={photo.label ?? "Vehicle photo"} className="w-full rounded-lg border border-[var(--line)]" />
                {photo.label ? <figcaption className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">{photo.label}</figcaption> : null}
              </figure>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-[0.8125rem] text-[var(--ink-muted)]">No photos are marked for the client yet. Mark the photos the insurer should see on the job.</p>
        )}
      </div>
    </div>
  );
}
