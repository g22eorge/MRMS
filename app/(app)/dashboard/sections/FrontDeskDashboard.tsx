import { linkRef } from "@/lib/routing/short-ref";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { formatPhoneDisplay } from "@/lib/phone";
import { loadOrgZone } from "@/lib/org-zone";
import { startOfDayIn } from "@/lib/date-ranges";
import { CREDIT_NOTE_AMOUNT_SELECT, jobAmountOwed } from "@/lib/commercial/amount-owed";
import { formatMoney, toBaseAmount } from "@/lib/currency";
import { formatEATTime } from "@/lib/date-eat";
import { getOrgModules } from "@/lib/module-access";
import { can } from "@/lib/permissions";
import { loadMoneyReceived } from "@/lib/finance/staff-revenue";
import { prisma } from "@/lib/prisma";

import { loadOrgBaseCurrency, type BranchScope } from "./data";
import { DashboardHero, type PermissionUser } from "./shared";
import { HomeTiles, WorkList, daysSince, deviceName, type WorkRow } from "./WorkList";

const METHOD_LABEL: Record<string, string> = {
  CASH: "Cash",
  MOBILE_MONEY: "Mobile money",
  BANK_TRANSFER: "Bank",
  CARD: "Card",
  OTHER: "Other",
};

const VISIT_LABEL: Record<string, string> = {
  COLLECTION: "Collection",
  DELIVERY: "Delivery",
  ONSITE_REPAIR: "On-site repair",
  ASSESSMENT: "Assessment",
  FOLLOWUP: "Follow-up",
};

/**
 * FRONT_DESK / INTAKE home: today at the counter. Who is coming to collect
 * (and what they owe), which quotes are waiting on the client, what was booked
 * in and paid today, and requests not yet turned into jobs. Everything is a
 * row to act on; nothing here needs a period picker.
 */
export async function FrontDeskDashboard({
  orgId,
  userName,
  permissionUser,
  branch = {},
}: {
  orgId: string;
  userName: string;
  permissionUser: PermissionUser;
  branch?: BranchScope;
}) {
  // FRONT_DESK takes payments and sees what a collecting client owes; the
  // INTAKE role shares this home without the money.
  const showMoney = can.viewFinancials(permissionUser);
  // A trade (lib/trades) books in its own kind of job, not a device.
  const tradeJobs = (await loadOrgTrade(orgId)).stages !== null;
  const now = new Date();
  const tz = await loadOrgZone(orgId);
  const todayStart = startOfDayIn(now, tz);

  const [baseCurrency, modules] = await Promise.all([
    loadOrgBaseCurrency(orgId),
    getOrgModules(orgId).catch(() => new Set<string>()),
  ]);
  const fieldEnabled = modules.has("FIELD");
  const posEnabled = modules.has("POS");

  const clientSelect = { select: { fullName: true, phone: true } } as const;

  const [
    readyCount, readyJobs,
    approvalCount, approvalJobs,
    bookedCount, bookedJobs,
    payments,
    requestCount, requests,
    visits,
  ] = await Promise.all([
    prisma.job.count({ where: { orgId, ...branch, status: "READY_FOR_PICKUP" } }),
    prisma.job.findMany({
      where: { orgId, ...branch, status: "READY_FOR_PICKUP" },
      orderBy: { updatedAt: "asc" },
      take: 8,
      select: {
        id: true, jobNumber: true, brand: true, model: true, updatedAt: true,
        clientBill: true, clientPaid: true,
        client: clientSelect,
        invoice: {
          select: {
            status: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true,
            creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
          },
        },
      },
    }),
    prisma.job.count({ where: { orgId, ...branch, status: "AWAITING_APPROVAL" } }),
    prisma.job.findMany({
      where: { orgId, ...branch, status: "AWAITING_APPROVAL" },
      orderBy: { updatedAt: "asc" },
      take: 6,
      select: { id: true, jobNumber: true, brand: true, model: true, quotedAt: true, updatedAt: true, lastClientContactAt: true, client: clientSelect },
    }),
    prisma.job.count({ where: { orgId, ...branch, receivedAt: { gte: todayStart } } }),
    prisma.job.findMany({
      where: { orgId, ...branch, receivedAt: { gte: todayStart } },
      orderBy: { receivedAt: "desc" },
      take: 6,
      select: { id: true, jobNumber: true, brand: true, model: true, receivedAt: true, client: clientSelect, createdBy: { select: { name: true } } },
    }),
    !showMoney ? Promise.resolve([]) : prisma.payment.findMany({
      where: { orgId, ...branch, receivedAt: { gte: todayStart } },
      orderBy: { receivedAt: "desc" },
      take: 300,
      select: {
        id: true, amount: true, currency: true, exchangeRateToBase: true, method: true, receivedAt: true, kind: true,
        invoice: { select: { id: true, invoiceNumber: true, customerName: true, client: { select: { fullName: true } } } },
        sale: { select: { id: true, saleNumber: true, client: { select: { fullName: true } } } },
      },
    }),
    prisma.repairRequest.count({ where: { orgId, ...branch, requestStatus: { in: ["PENDING_FRONT_DESK", "PENDING_INTAKE"] } } }),
    prisma.repairRequest.findMany({
      where: { orgId, ...branch, requestStatus: { in: ["PENDING_FRONT_DESK", "PENDING_INTAKE"] } },
      orderBy: { createdAt: "asc" },
      take: 4,
      select: { id: true, requestNumber: true, customerName: true, brand: true, model: true, handoverMethod: true, createdAt: true },
    }),
    fieldEnabled
      ? prisma.fieldVisit.findMany({
          where: {
            orgId,
            ...branch,
            scheduledAt: { gte: todayStart, lt: new Date(todayStart.getTime() + 86_400_000) },
            status: { not: "CANCELLED" },
          },
          orderBy: { scheduledAt: "asc" },
          take: 6,
          select: {
            id: true, type: true, status: true, scheduledAt: true, contactName: true,
            assignedTo: { select: { name: true } }, job: { select: { id: true, jobNumber: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  const owedOn = (job: (typeof readyJobs)[number]): number => jobAmountOwed(job, job.invoice, baseCurrency);

  const readyRows: WorkRow[] = readyJobs.map((job) => {
    const owed = owedOn(job);
    const waiting = daysSince(job.updatedAt, now);
    return {
      key: job.id,
      href: `/jobs/${linkRef(job.jobNumber, job.id)}`,
      title: job.client?.fullName || deviceName(job.brand, job.model, job.jobNumber),
      sub: `${deviceName(job.brand, job.model)} · ${job.jobNumber}${job.client?.phone ? ` · ${formatPhoneDisplay(job.client.phone)}` : ""}`,
      right: !showMoney ? null : owed > 0 ? `${formatMoney(owed, baseCurrency)} due` : "Paid",
      rightSub: waiting.days === 0 ? "ready today" : `waiting ${waiting.label}`,
      tone: !showMoney ? (waiting.days >= 7 ? "crit" : null) : owed > 0 ? (waiting.days >= 7 ? "crit" : "warn") : "good",
    };
  });

  const approvalRows: WorkRow[] = approvalJobs.map((job) => {
    const since = daysSince(job.quotedAt ?? job.updatedAt, now);
    const contacted = job.lastClientContactAt ? daysSince(job.lastClientContactAt, now) : null;
    return {
      key: job.id,
      href: `/jobs/${linkRef(job.jobNumber, job.id)}`,
      title: job.client?.fullName || job.jobNumber,
      sub: `${deviceName(job.brand, job.model)} · ${job.client?.phone ? formatPhoneDisplay(job.client.phone) : job.jobNumber}`,
      right: since.days === 0 ? "quoted today" : `${since.label}`,
      rightSub: contacted ? (contacted.days === 0 ? "called today" : `last call ${contacted.label} ago`) : "not called yet",
      tone: since.days >= 3 ? "crit" : since.days >= 1 ? "warn" : null,
    };
  });

  const bookedRows: WorkRow[] = bookedJobs.map((job) => ({
    key: job.id,
    href: `/jobs/${linkRef(job.jobNumber, job.id)}`,
    title: job.client?.fullName || job.jobNumber,
    sub: `${deviceName(job.brand, job.model)} · ${job.jobNumber}`,
    right: formatEATTime(job.receivedAt),
    rightSub: job.createdBy?.name ?? null,
  }));

  const paymentBase = (p: (typeof payments)[number]) =>
    toBaseAmount({ amount: p.amount, currency: p.currency, baseCurrency, exchangeRateToBase: p.exchangeRateToBase });
  // The one rule for money in (lib/finance/staff-revenue): payments less
  // refunds, write-offs left out, in base currency (finding 100).
  const takenToday = showMoney
    ? (await loadMoneyReceived({ orgId, baseCurrency, range: { start: todayStart }, branchId: branch.branchId })).total
    : 0;
  const paymentRows: WorkRow[] = payments.slice(0, 6).map((p) => {
    const who = p.invoice?.client?.fullName || p.invoice?.customerName || p.sale?.client?.fullName || "Walk-in";
    const doc = p.invoice?.invoiceNumber || p.sale?.saleNumber || null;
    return {
      key: p.id,
      href: p.invoice ? `/documents/invoices/${linkRef(p.invoice.invoiceNumber, p.invoice.id)}` : "/documents/receipts",
      title: who,
      sub: [METHOD_LABEL[p.method] ?? p.method, doc, formatEATTime(p.receivedAt)].filter(Boolean).join(" · "),
      right: formatMoney(paymentBase(p), baseCurrency),
    };
  });

  const requestRows: WorkRow[] = requests.map((r) => ({
    key: r.id,
    href: "/intake",
    title: r.customerName,
    sub: `${deviceName(r.brand, r.model)} · ${r.requestNumber}`,
    right: r.handoverMethod === "REQUEST_PICKUP" ? "Needs collecting" : null,
    rightSub: daysSince(r.createdAt, now).days === 0 ? "sent today" : `${daysSince(r.createdAt, now).label} ago`,
    tone: r.handoverMethod === "REQUEST_PICKUP" ? "warn" : null,
  }));

  const visitRows: WorkRow[] = visits.map((v) => ({
    key: v.id,
    href: v.job ? `/jobs/${linkRef(v.job.jobNumber, v.job.id)}` : "/jobs",
    title: `${v.type === "ONSITE_REPAIR" && tradeJobs ? "On-site work" : VISIT_LABEL[v.type] ?? v.type}${v.contactName ? ` · ${v.contactName}` : ""}`,
    sub: [v.job?.jobNumber, v.assignedTo?.name].filter(Boolean).join(" · ") || null,
    right: formatEATTime(v.scheduledAt),
    rightSub: v.status === "COMPLETED" ? "done" : v.status === "FAILED" ? "failed" : v.status === "SCHEDULED" ? "booked" : "on the way",
    tone: v.status === "COMPLETED" ? "good" : v.status === "FAILED" ? "crit" : null,
  }));

  const readyOwing = readyJobs.filter((j) => owedOn(j) > 0).length;
  const firstName = userName.split(" ")[0] || userName;

  return (
    <div className="space-y-4">
      <DashboardHero
        title={`Front desk · ${firstName}`}
        summary={`Today: ${bookedCount} booked in${showMoney ? ` · ${payments.length} payment${payments.length === 1 ? "" : "s"}` : ""} · ${readyCount} waiting to collect`}
        primaryHref="/jobs/new"
        primaryLabel={tradeJobs ? "Book in a job" : "Book in a device"}
        secondaryHref={showMoney ? "/documents/receipts" : "/intake"}
        secondaryLabel={showMoney ? "Take payment" : "Open intake"}
        extraActions={posEnabled ? [{ href: "/pos", label: "New sale" }] : undefined}
      />

      <HomeTiles
        tiles={[
          { label: "Ready to collect", value: readyCount, href: "/jobs?status=READY_FOR_PICKUP", sub: !showMoney ? "call to collect" : readyOwing > 0 ? `${readyOwing} still owe money` : "all paid up" },
          { label: "Awaiting approval", value: approvalCount, href: "/jobs?status=AWAITING_APPROVAL", sub: "call the client", tone: approvalRows.some((r) => r.tone === "crit") ? "warn" : null },
          { label: "Booked in today", value: bookedCount, href: "/jobs?status=RECEIVED" },
          showMoney && can.viewTotals(permissionUser)
            ? { label: "Taken today", value: formatMoney(takenToday, baseCurrency), href: "/documents/receipts", sub: `${payments.length} payment${payments.length === 1 ? "" : "s"}` }
            : { label: "Requests to book in", value: requestCount, href: "/intake", tone: requestCount > 0 ? "warn" as const : null },
        ]}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <WorkList
            title="Ready to collect"
            count={readyCount}
            rows={readyRows}
            href="/jobs?status=READY_FOR_PICKUP"
            empty="Nothing waiting for collection."
          />
          <WorkList
            title="Waiting on the client's approval"
            count={approvalCount}
            rows={approvalRows}
            href="/jobs?status=AWAITING_APPROVAL"
            empty="No quotes waiting on a client."
          />
          {requestCount > 0 ? (
            <WorkList
              title="Requests to book in"
              count={requestCount}
              rows={requestRows}
              href="/intake"
              hrefLabel="Open intake"
              empty=""
            />
          ) : null}
        </div>
        <div className="min-w-0 space-y-4">
          <WorkList
            title="Booked in today"
            count={bookedCount}
            rows={bookedRows}
            href="/jobs"
            hrefLabel="All jobs"
            empty="Nothing booked in yet today."
          />
          {showMoney ? <WorkList
            title="Payments today"
            count={payments.length}
            rows={paymentRows}
            href="/documents/receipts"
            hrefLabel="Receipts"
            empty="No payments taken yet today."
          /> : null}
          {fieldEnabled ? (
            <WorkList
              title="Collections and deliveries today"
              count={visits.length}
              rows={visitRows}
              empty="None booked for today."
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
