// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { costsFor } from "@/lib/inventory/cost-privacy";
import { loadPriceList } from "@/lib/trades/price-list-server";
import { canFollow } from "@/lib/nav/page-guards";
import { redirect } from "next/navigation";
import { loadSalesPeople } from "@/lib/sales/sales-person";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { NewQuotationForm } from "./NewQuotationForm";
import { leadScopeWhere } from "@/lib/leads/access";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { shortId } from "@/lib/routing/short-ref";
import { readFailed } from "@/lib/read-failed";

export default async function NewQuotationPage({
  searchParams,
}: {
  searchParams: Promise<{ leadId?: string; clientId?: string }>;
}) {
  const { user, orgId, org } = await requireOrgSession();

  if (!can.createQuotations(user)) {
    redirect("/sales");
  }

  const params = await searchParams;
  const currency = org.baseCurrency;
  const canOverrideDiscount = can.overrideDiscount(user);

  const [leadName, clientName, clients, leads, parts, taxRates, branding] = await Promise.all([
    params.leadId
      ? prisma.lead.findFirst({
          where: {
            id: params.leadId,
            orgId,
            ...leadScopeWhere(user, !can.viewAllSales(user)),
          },
          select: { fullName: true },
        }).then((l) => l?.fullName ?? null).catch(readFailed("(app)/sales/quotations/new/page.tsx", null))
      : Promise.resolve(null),
    params.clientId
      ? prisma.client.findFirst({ where: { id: params.clientId, orgId }, select: { fullName: true } }).then((c) => c?.fullName ?? null)
      : Promise.resolve(null),
    prisma.client.findMany({
      where: { orgId },
      orderBy: { fullName: "asc" },
      take: 300,
      select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true, wholesale: true },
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
    prisma.part.findMany({
      where: { orgId, isActive: true },
      orderBy: [{ name: "asc" }],
      take: 500,
      select: { id: true, sku: true, name: true, unitCost: true, sellingPrice: true, wholesalePrice: true, wholesaleMinQty: true, taxable: true, taxRate: true, qtyOnHand: true },
    }).then(costsFor(user)),
    prisma.taxRate.findMany({
      where: { orgId, isActive: true, appliesToSales: true },
      orderBy: [{ isDefault: "desc" }, { code: "asc" }],
      select: { id: true, name: true, code: true, rate: true, isDefault: true },
    }),
    getDocumentBrandingSettings(orgId),
  ]);

  const defaultTaxRate = taxRates.find((rate) => rate.isDefault) ?? null;
  // Back to where it was started from: the lead, the client, or the list.
  const backHref = params.leadId && leadName
    ? `/sales/leads/${shortId(params.leadId)}`
    : params.clientId && clientName
      ? `/clients/${shortId(params.clientId)}`
      : "/documents/quotations";

  return (
    <div className="space-y-4">
      <RecordActionBar
        backHref={backHref}
        title={leadName ? `New quotation for ${leadName}` : clientName ? `New quotation for ${clientName}` : "New quotation"}
      />

      <NewQuotationForm
        leadId={params.leadId}
        clientId={params.clientId}
        currency={currency}
        currencies={org.supportedCurrencies}
        canOverrideDiscount={canOverrideDiscount}
        canEditTaxRates={canFollow("/finance/tax-rates", user)}
        clients={toClientSafe(clients)}
        leads={toClientSafe(leads)}
        parts={toClientSafe(parts)}
        priceList={await loadPriceList(orgId)}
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
