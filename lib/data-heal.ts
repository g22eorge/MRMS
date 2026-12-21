import { postMissingExpensePaymentEntries } from "@/lib/commercial/expense-payments";
import { healDocumentNumbers, type DocumentNumberHealResult } from "@/lib/document-number-heal";
import type { Db } from "@/lib/prisma";
import { jobHistoryWrite } from "@/lib/audit/record";

type RunDataHealOptions = {
  dryRun?: boolean;
  actorUserId?: string;
  limit?: number;
};

export async function runDataHeal(prisma: Db, options: RunDataHealOptions = {}) {
  const dryRun = options.dryRun === true;
  const limit = options.limit ?? 250;

  // Job statuses are not normalised here. This used to fold the external and
  // waiting-for-parts statuses into IN_REPAIR / REFERRED every night, a leftover
  // from when those statuses were retired. They are live choices again (see the
  // transition table in app/(app)/jobs/[id]/actions.ts), so the nightly run was
  // silently undoing staff status changes with no history row or notification.

  const jobsWithoutAudit = await prisma.job.findMany({
    where: { auditLogs: { none: {} } },
    select: {
      id: true,
      jobNumber: true,
      orgId: true,
      createdById: true,
    },
    orderBy: { updatedAt: "desc" },
    take: limit,
  });

  let auditLogsCreated = 0;
  if (!dryRun) {
    for (const job of jobsWithoutAudit) {
      await jobHistoryWrite(prisma, {
          orgId: job.orgId,
          jobId: job.id,
          userId: job.createdById,
          action: "JOB_CREATED",
          detail: JSON.stringify({
            source: "data-heal",
            backfilled: true,
            reason: "missing initial audit log",
          }),
        });
      auditLogsCreated += 1;
    }
  }

  // Document numbering: counters behind the numbers in use, and invoice
  // numbers held by two documents. See lib/document-number-heal.ts. Before the
  // early return below, for the same reason as the stock-ledger step.
  let documentNumbers: DocumentNumberHealResult | null = null;
  try {
    documentNumbers = await healDocumentNumbers(prisma, { dryRun, actorUserId: options.actorUserId });
  } catch (error) {
    console.error("[data-heal] document number heal failed:", error);
  }

  // Old job billing records brought in line with ADR-006, as the owner
  // decided (issue #11, slice 4). Both rules can only match jobs from before
  // it: new no-charge jobs are issued a zero invoice when they finish, and
  // nothing can mark a job client-paid by hand any more. Both are idempotent.
  //
  // 1. A finished job with nothing to charge and no invoice gets a PAID zero
  //    invoice, so it leaves the unpaid lists.
  // 2. A job marked client-paid by hand, with a bill and no invoice, gets its
  //    invoice issued and the payment recorded on the date it was marked paid.
  const { invoiceNoChargeJob, recordLegacyClientPayment } = await import("@/lib/commercial/job-invoice");
  const noChargeJobs = await prisma.job.findMany({
    // A job closed with no price gets no invoice at all (owner, 2026-12-21);
    // a closed job set to no charge, and a finished one, still do.
    where: {
      invoice: { is: null },
      OR: [
        { status: "COMPLETED", OR: [{ clientBill: null }, { clientBill: 0 }] },
        { status: "CLOSED", clientBill: 0 },
      ],
    },
    select: { id: true, orgId: true, jobNumber: true },
    orderBy: { completedAt: "asc" },
    take: limit,
  });
  const paidJobsWithoutInvoice = await prisma.job.findMany({
    where: { clientPaid: true, clientBill: { gt: 0 }, invoice: { is: null } },
    select: { id: true, orgId: true, jobNumber: true },
    orderBy: { completedAt: "asc" },
    take: limit,
  });
  const noChargeJobsInvoiced: string[] = [];
  const paidJobsRecorded: string[] = [];
  for (const job of noChargeJobs) {
    if (dryRun) {
      noChargeJobsInvoiced.push(job.jobNumber);
      continue;
    }
    const done = await prisma
      .$transaction((tx) => invoiceNoChargeJob(tx, { orgId: job.orgId, jobId: job.id, actorUserId: options.actorUserId ?? null }))
      .catch((error) => {
        console.error("[data-heal] zero invoice for no-charge job failed", { jobNumber: job.jobNumber, error });
        return null;
      });
    if (done?.ok) noChargeJobsInvoiced.push(job.jobNumber);
  }
  for (const job of paidJobsWithoutInvoice) {
    if (dryRun) {
      paidJobsRecorded.push(job.jobNumber);
      continue;
    }
    const done = await prisma
      .$transaction((tx) => recordLegacyClientPayment(tx, { orgId: job.orgId, jobId: job.id }))
      .catch((error) => {
        console.error("[data-heal] recording a hand-marked paid job failed", { jobNumber: job.jobNumber, error });
        return null;
      });
    if (done?.ok) paidJobsRecorded.push(job.jobNumber);
  }

  const candidates = await prisma.job.findMany({
    where: {
      OR: [{ brand: "Unknown" }, { model: "Unknown" }, { deviceType: "OTHER" }],
    },
    include: {
      device: {
        select: {
          brand: true,
          model: true,
          deviceType: true,
        },
      },
    },
    orderBy: { updatedAt: "desc" },
    take: limit,
  });

  // Paid-in-full invoices stranded as ISSUED (balance 0, still listed as
  // collectable). Rewrites used to persist totals without recomputing paid
  // state; re-syncing flips them PAID and mirrors the job to paid.
  // Detection reads payment ROWS, not the stored paidAmount (which is exactly
  // what drifted) — then sync recomputes authoritatively. Credit notes count
  // toward settled: sync has treated paid + credited >= total as PAID since
  // that rule was introduced, and invoices credited before then are stranded.
  const stuckCandidates = await prisma.invoice.findMany({
    where: { status: "ISSUED" },
    select: {
      id: true, orgId: true, invoiceNumber: true, totalAmount: true, currency: true, exchangeRateToBase: true,
      creditNotes: { select: { totalAmount: true, currency: true, exchangeRateToBase: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: limit,
  });
  const { toBaseAmount } = await import("@/lib/currency");
  const { sumCreditedBase } = await import("@/lib/commercial/amount-owed");
  const orgIds = [...new Set(stuckCandidates.map((c) => c.orgId).filter(Boolean))];
  const orgs = await prisma.organization.findMany({
    where: { id: { in: orgIds } },
    select: { id: true, baseCurrency: true },
  });
  const orgBase = new Map(orgs.map((o) => [o.id, o.baseCurrency ?? "UGX"]));
  function baseCurrencyOf(orgId: string | null) {
    if (!orgId) return "UGX";
    return orgBase.get(orgId) ?? "UGX";
  }
  const stuckPayments = stuckCandidates.length > 0
    ? await prisma.payment.findMany({
        where: { invoiceId: { in: stuckCandidates.map((c) => c.id) } },
        select: { invoiceId: true, amount: true, currency: true, exchangeRateToBase: true, kind: true },
      })
    : [];
  const paymentsByInvoice = new Map<string, typeof stuckPayments>();
  for (const p of stuckPayments) {
    const key = p.invoiceId ?? "";
    const list = paymentsByInvoice.get(key) ?? [];
    list.push(p);
    paymentsByInvoice.set(key, list);
  }
  let invoicesResynced = 0;
  const resyncedNumbers: string[] = [];
  for (const inv of stuckCandidates) {
    const base = await baseCurrencyOf(inv.orgId);
    const totalBase = toBaseAmount({
      amount: inv.totalAmount, currency: inv.currency, baseCurrency: base, exchangeRateToBase: inv.exchangeRateToBase,
    });
    const paidBase = (paymentsByInvoice.get(inv.id) ?? []).reduce((sum, p) => {
      const signed = (p.kind === "REFUND" ? -1 : 1) * toBaseAmount({
        amount: p.amount, currency: p.currency, baseCurrency: base, exchangeRateToBase: p.exchangeRateToBase,
      });
      return sum + signed;
    }, 0);
    const creditedBase = sumCreditedBase(inv.creditNotes, base, inv.totalAmount > 0 ? totalBase / inv.totalAmount : 1);
    if (!(totalBase > 0 && paidBase + creditedBase >= totalBase)) continue;
    resyncedNumbers.push(inv.invoiceNumber);
    if (dryRun) continue;
    try {
      const { syncInvoicePaymentState } = await import("@/lib/commercial/payment-sync");
      await prisma.$transaction(async (tx) => {
        await syncInvoicePaymentState(tx, {
          orgId: inv.orgId,
          invoiceId: inv.id,
          baseCurrency: base,
        });
      });
      invoicesResynced += 1;
    } catch (error) {
      console.error(`[data-heal] resync invoice ${inv.invoiceNumber} failed:`, error);
    }
  }


  // Link legacy complaints to their client: rows predating the client link
  // match by phone, which leaks across shared/company lines. Link only when
  // exactly one client in the org holds the number — ambiguity keeps the
  // legacy phone match rather than misattributing.
  let complaintsLinked = 0;
  let complaintsAmbiguous = 0;
  try {
    const unlinked = await prisma.complaint.findMany({
      where: { clientId: null, clientPhone: { not: "" } },
      select: { id: true, orgId: true, clientPhone: true },
      take: limit,
    });
    const owners = new Map<string, string | null>();
    // Batch client lookups by orgId instead of one query per (orgId, phone) pair.
    const phonesByOrg = new Map<string, Set<string>>();
    for (const row of unlinked) {
      const key = `${row.orgId}::${row.clientPhone}`;
      if (!owners.has(key)) {
        if (!phonesByOrg.has(row.orgId)) phonesByOrg.set(row.orgId, new Set());
        phonesByOrg.get(row.orgId)!.add(row.clientPhone);
      }
    }
    for (const [orgId, phones] of phonesByOrg) {
      const clients = await prisma.client.findMany({
        where: { orgId, phone: { in: [...phones] } },
        select: { id: true, phone: true },
      });
      const byPhone = new Map<string, string[]>();
      for (const c of clients) {
        const list = byPhone.get(c.phone) ?? [];
        list.push(c.id);
        byPhone.set(c.phone, list);
      }
      for (const phone of phones) {
        const key = `${orgId}::${phone}`;
        const ids = byPhone.get(phone) ?? [];
        owners.set(key, ids.length === 1 ? ids[0] : null);
        if (ids.length !== 1) complaintsAmbiguous += 1;
      }
    }
    for (const row of unlinked) {
      const key = `${row.orgId}::${row.clientPhone}`;
      const ownerId = owners.get(key);
      if (!ownerId) continue;
      complaintsLinked += 1;
      if (dryRun) continue;
      await prisma.complaint.update({ where: { id: row.id }, data: { clientId: ownerId } });
    }
  } catch {
    // DB behind schema (no clientId column yet) — skip silently.
  }


  if (candidates.length === 0) {
    return {
      ok: true,
      dryRun,
      checked: 0,
      fixed: 0,
      pending: 0,
      auditLogsCreated,
      jobsMissingAuditLogs: dryRun ? jobsWithoutAudit.length : 0,
      invoicesResynced,
      resyncedInvoiceNumbers: resyncedNumbers.slice(0, 50),
      noChargeJobsInvoiced: noChargeJobsInvoiced.slice(0, 50),
      paidJobsRecorded: paidJobsRecorded.slice(0, 50),
      documentNumbers,
      complaintsLinked: 0,
      complaintsAmbiguous: 0,
      changes: [],
    };
  }

  const jobIds = candidates.map((job) => job.id);
  const linkedRequests = await prisma.repairRequest.findMany({
    where: { linkedJobId: { in: jobIds } },
    select: {
      linkedJobId: true,
      brand: true,
      model: true,
      deviceType: true,
      updatedAt: true,
    },
    orderBy: { updatedAt: "desc" },
  });

  const requestByJobId = new Map<string, (typeof linkedRequests)[number]>();
  for (const req of linkedRequests) {
    if (!req.linkedJobId) continue;
    if (!requestByJobId.has(req.linkedJobId)) {
      requestByJobId.set(req.linkedJobId, req);
    }
  }

  const actorUserId =
    options.actorUserId
    ?? (await prisma.user.findFirst({ where: { role: "ADMIN", isActive: true }, select: { id: true } }))?.id
    ?? null;

  const changes: Array<{
    id: string;
    jobNumber: string;
    from: { brand: string; model: string; deviceType: string };
    to: { brand: string; model: string; deviceType: string };
  }> = [];

  for (const job of candidates) {
    const req = requestByJobId.get(job.id);
    const deviceBrand = job.device?.brand?.trim() || null;
    const reqBrand = req?.brand?.trim() || null;
    const deviceModel = job.device?.model?.trim() || null;
    const reqModel = req?.model?.trim() || null;
    const deviceType = job.device?.deviceType;
    const reqType = req?.deviceType;

    const nextBrand = job.brand === "Unknown" ? (deviceBrand || reqBrand || job.brand) : job.brand;
    const nextModel = job.model === "Unknown" ? (deviceModel || reqModel || job.model) : job.model;
    const nextDeviceType =
      job.deviceType === "OTHER"
        ? (deviceType && deviceType !== "OTHER" ? deviceType : reqType && reqType !== "OTHER" ? reqType : job.deviceType)
        : job.deviceType;

    const changed = nextBrand !== job.brand || nextModel !== job.model || nextDeviceType !== job.deviceType;
    if (!changed) continue;

    changes.push({
      id: job.id,
      jobNumber: job.jobNumber,
      from: { brand: job.brand, model: job.model, deviceType: job.deviceType },
      to: { brand: nextBrand, model: nextModel, deviceType: nextDeviceType },
    });

    if (dryRun) continue;

    await prisma.job.update({
      where: { id: job.id },
      data: { brand: nextBrand, model: nextModel, deviceType: nextDeviceType },
    });

    if (actorUserId) {
      await jobHistoryWrite(prisma, {
          jobId: job.id,
          orgId: job.orgId,
          userId: actorUserId,
          action: "DATA_HEAL_JOB_DEVICE_FIELDS",
          detail: JSON.stringify({
            from: { brand: job.brand, model: job.model, deviceType: job.deviceType },
            to: { brand: nextBrand, model: nextModel, deviceType: nextDeviceType },
            source: "data-heal",
          }),
        });
    }
  }

  const pending = await prisma.job.count({
    where: { OR: [{ brand: "Unknown" }, { model: "Unknown" }, { deviceType: "OTHER" }] },
  });

  // Expense payments that never reached the ledger (issue #22).
  const expensePaymentEntries = await postMissingExpensePaymentEntries(prisma, { dryRun });

  return {
    ok: true,
    dryRun,
    checked: candidates.length,
    fixed: changes.length,
    pending,
    auditLogsCreated,
    jobsMissingAuditLogs: dryRun ? jobsWithoutAudit.length : 0,
    invoicesResynced,
    resyncedInvoiceNumbers: resyncedNumbers.slice(0, 50),
    noChargeJobsInvoiced: noChargeJobsInvoiced.slice(0, 50),
    paidJobsRecorded: paidJobsRecorded.slice(0, 50),
    documentNumbers,
    expensePaymentEntries,
    complaintsLinked,
    complaintsAmbiguous,
    changes: changes.slice(0, 50),
  };
}
