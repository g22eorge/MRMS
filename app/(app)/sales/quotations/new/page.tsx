// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { loadSalesPeople } from "@/lib/sales/sales-person";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { NewQuotationForm } from "./NewQuotationForm";
import { branchWhere } from "@/lib/branches/scope";
import { leadScopeWhere } from "@/lib/leads/access";

export default async function NewQuotationPage({
  searchParams,
}: {
  searchParams: Promise<{ leadId?: string; clientId?: string; jobId?: string }>;
}) {
  const { user, orgId, org } = await requireOrgSession();

  if (!can.createQuotations(user)) {
    redirect("/sales");
  }

  const params = await searchParams;
  const currency = org.baseCurrency;
  const canOverrideDiscount = can.overrideDiscount(user);

  const [leadName, clientName, clients, leads, jobs, parts, taxRates, branding] = await Promise.all([
    params.leadId
      ? prisma.lead.findFirst({
          where: {
            id: params.leadId,
            orgId,
            ...leadScopeWhere(user, !can.viewAllSales(user)),
          },
          select: { fullName: true },
        }).then((l) => l?.fullName ?? null).catch(() => null)
      : Promise.resolve(null),
    params.clientId
      ? prisma.client.findFirst({ where: { id: params.clientId, orgId }, select: { fullName: true } }).then((c) => c?.fullName ?? null)
      : Promise.resolve(null),
    prisma.client.findMany({
      where: { orgId },
      orderBy: { fullName: "asc" },
      take: 300,
      select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true },
    }),
    prisma.lead.findMany({
      where: {
        orgId,
        status: { notIn: ["LOST", "STALE"] },
        ...leadScopeWhere(user, !can.viewAllSales(user)),
      },
      orderBy: { updatedAt: "desc" },
      take: 150,
      select: { id: true, fullName: true, phone: true, organization: true, interest: true },
    }),
    prisma.job.findMany({
      where: {
        orgId,
        ...branchWhere(user),
        status: { notIn: ["CLOSED"] },
        ...(!can.viewAllSales(user) ? { OR: [{ assignedToId: user.id }, { createdById: user.id }] } : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: 150,
      select: { id: true, jobNumber: true, brand: true, model: true, client: { select: { fullName: true, phone: true, address: true, organization: true } } },
    }),
    prisma.part.findMany({
      where: { orgId, isActive: true },
      orderBy: [{ name: "asc" }],
      take: 500,
      select: { id: true, sku: true, name: true, unitCost: true, sellingPrice: true, taxable: true, taxRate: true, qtyOnHand: true },
    }),
    prisma.taxRate.findMany({
      where: { orgId, isActive: true, appliesToSales: true },
      orderBy: [{ isDefault: "desc" }, { code: "asc" }],
      select: { id: true, name: true, code: true, rate: true, isDefault: true },
    }),
    getDocumentBrandingSettings(orgId),
  ]);

  const defaultTaxRate = taxRates.find((rate) => rate.isDefault) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-[1.0625rem] font-bold text-[var(--ink)]">New quotation</h1>
        {leadName ? <p className="text-[0.8125rem] text-[var(--ink-muted)]">Lead: {leadName}</p> : null}
        {clientName ? <p className="text-[0.8125rem] text-[var(--ink-muted)]">Client: {clientName}</p> : null}
      </div>

      <NewQuotationForm
        leadId={params.leadId}
        clientId={params.clientId}
        jobId={params.jobId}
        currency={currency}
        currencies={org.supportedCurrencies}
        canOverrideDiscount={canOverrideDiscount}
        clients={toClientSafe(clients)}
        leads={toClientSafe(leads)}
        jobs={toClientSafe(jobs)}
        parts={toClientSafe(parts)}
        taxRates={toClientSafe(taxRates)}
        defaultTaxApplicable={branding.vatDefaultApplicable}
        defaultTaxRate={defaultTaxRate?.rate ?? branding.vatRatePercent}
        defaultTaxLabel={defaultTaxRate?.code ?? branding.vatLabel}
        salesPeople={await loadSalesPeople(prisma, orgId, user)}
        defaultSalesPersonId={user.id}
      />
    </div>
  );
}
