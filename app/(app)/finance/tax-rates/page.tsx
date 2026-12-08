import { pageAdmits } from "@/lib/nav/page-guards";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { RowActionsMenu, MenuActionButton, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { DataTable } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";

import { CreateTaxRateDialog, type TaxRateFormState } from "./CreateTaxRateDialog";
export const dynamic = "force-dynamic";

export default async function TaxRatesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; error?: string; status?: string }>;
}) {
  const sp = await searchParams;
  const q = sp.q?.toLowerCase().trim() ?? "";
  const { user, orgId } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  if (!pageAdmits("/finance/tax-rates", user)) redirect("/dashboard");

  const taxRates = await prisma.taxRate.findMany({
    where: { orgId },
    orderBy: [{ isDefault: "desc" }, { code: "asc" }],
  });
  const matchingTaxRates = q
    ? taxRates.filter((r) => r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q))
    : taxRates;
  // The tabs narrow the rows already loaded.
  const statusFilter = ["active", "inactive"].includes(sp.status ?? "") ? (sp.status as string) : "all";
  const inTab = (r: (typeof taxRates)[number], tab: string) =>
    tab === "active" ? r.isActive : tab === "inactive" ? !r.isActive : true;
  const filteredTaxRates = matchingTaxRates.filter((r) => inTab(r, statusFilter));
  const activeRates = taxRates.filter((r) => r.isActive).length;
  const defaultRate = taxRates.find((r) => r.isDefault);

  async function createTaxRateAction(_prev: TaxRateFormState, formData: FormData): Promise<TaxRateFormState> {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!["ADMIN", "MANAGER"].includes(user.role)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const name = String(formData.get("name") ?? "").trim();
    const code = String(formData.get("code") ?? "").trim().toUpperCase();
    const rateRaw = Number(String(formData.get("rate") ?? "").trim());
    const isDefault = formData.get("isDefault") === "on";
    const appliesToSales = formData.get("appliesToSales") === "on";
    const appliesToPurchases = formData.get("appliesToPurchases") === "on";

    if (!name || !code) {
      return { error: "A tax rate needs a name and a code." };
    }
    if (!Number.isFinite(rateRaw) || rateRaw < 0) {
      return { error: "Enter a rate of zero or more." };
    }

    const existing = await prisma.taxRate.findFirst({ where: { orgId, code } });
    if (existing) {
      // The old inline form silently did nothing on a duplicate.
      return { error: `A tax rate with code ${code} already exists.` };
    }

    if (isDefault) {
      await prisma.taxRate.updateMany({ where: { orgId, isDefault: true }, data: { isDefault: false } });
    }

    const taxRate = await prisma.taxRate.create({
      data: { orgId, name, code, rate: rateRaw, isDefault, appliesToSales, appliesToPurchases },
    });

    await writeSystemAuditEvent({
      orgId,
      entityType: "TaxRate",
      entityId: taxRate.id,
      action: "TAX_RATE_CREATED",
      summary: `${code} — ${name} — ${rateRaw}%`,
      actorUserId: user.id,
    });

    revalidatePath("/finance/tax-rates");
    return null;
  }

  async function toggleTaxRateAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!["ADMIN", "MANAGER"].includes(user.role)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const taxRateId = String(formData.get("taxRateId") ?? "").trim();
    const action = String(formData.get("action") ?? "").trim();
    if (!taxRateId) return;

    const rate = await prisma.taxRate.findFirst({ where: { id: taxRateId, orgId } });
    if (!rate) return;

    if (action === "setDefault") {
      await prisma.taxRate.updateMany({ where: { orgId, isDefault: true }, data: { isDefault: false } });
      await prisma.taxRate.update({ where: { id: taxRateId }, data: { isDefault: true, isActive: true } });
    } else {
      await prisma.taxRate.update({ where: { id: taxRateId }, data: { isActive: !rate.isActive } });
    }

    revalidatePath("/finance/tax-rates");
  }

  async function deleteTaxRateAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    if (!["ADMIN"].includes(user.role)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const taxRateId = String(formData.get("taxRateId") ?? "").trim();
    if (!taxRateId) return;

    const rate = await prisma.taxRate.findFirst({ where: { id: taxRateId, orgId }, select: { code: true, name: true } });
    if (!rate) return;

    await prisma.taxRate.delete({ where: { id: taxRateId } });

    await writeSystemAuditEvent({
      orgId,
      entityType: "TaxRate",
      entityId: taxRateId,
      action: "TAX_RATE_DELETED",
      summary: `Deleted ${rate.code} — ${rate.name}`,
      actorUserId: user.id,
    });

    revalidatePath("/finance/tax-rates");
  }

  // Named so the same actions menu renders in the desktop table AND mobile card.
  const renderRateActions = (rate: (typeof filteredTaxRates)[number]) => (
    <RowActionsMenu label={`Actions for ${rate.code}`}>
      <form action={toggleTaxRateAction}>
        <input type="hidden" name="taxRateId" value={rate.id} />
        <input type="hidden" name="action" value="toggle" />
        <MenuActionButton icon={rate.isActive ? "close" : "save"}>{rate.isActive ? "Stop using it" : "Use it again"}</MenuActionButton>
      </form>
      {!rate.isDefault && (
        <form action={toggleTaxRateAction}>
          <input type="hidden" name="taxRateId" value={rate.id} />
          <input type="hidden" name="action" value="setDefault" />
          <MenuActionButton icon="save" tone="accent">Make it the default</MenuActionButton>
        </form>
      )}
      <MenuDestructiveRow>
        <form action={deleteTaxRateAction}>
          <input type="hidden" name="taxRateId" value={rate.id} />
          <ConfirmSubmitButton
            message={`Delete tax rate ${rate.code}? This cannot be undone.`}
            className="w-full px-3 py-1.5 text-left text-sm text-red-600 hover:bg-red-500/10 dark:text-red-400"
          >
            Delete
          </ConfirmSubmitButton>
        </form>
      </MenuDestructiveRow>
    </RowActionsMenu>
  );

  type Rate = (typeof filteredTaxRates)[number];
  const searchText = sp.q?.trim() ?? "";
  const listHref = (status: string, query: string) => {
    const p = new URLSearchParams();
    if (status !== "all") p.set("status", status);
    if (query) p.set("q", query);
    const qs = p.toString();
    return qs ? `/finance/tax-rates?${qs}` : "/finance/tax-rates";
  };
  const usedOn = (rate: Rate) =>
    [rate.appliesToSales ? "sales" : null, rate.appliesToPurchases ? "purchases" : null].filter(Boolean).join(" and ");
  const statusBadges = (rate: Rate) => (
    <span className="inline-flex shrink-0 items-center gap-1">
      {rate.isDefault ? <StatusBadge tone="info">Default</StatusBadge> : null}
      <StatusBadge tone={rate.isActive ? "success" : "neutral"}>{rate.isActive ? "Active" : "Not in use"}</StatusBadge>
    </span>
  );
  const yesNo = (on: boolean) =>
    on ? <span className="text-[var(--ink)]">Yes</span> : <span className="text-[var(--ink-muted)]">—</span>;

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      <FormErrorBanner message={sp.error} />

      <StatCards
        cards={[
          { label: "Tax rates", value: taxRates.length, sub: "set up", muted: taxRates.length === 0 },
          { label: "Active", value: activeRates, sub: "in use", tone: activeRates > 0 ? "good" : "neutral", muted: activeRates === 0, href: "/finance/tax-rates?status=active" },
          { label: "Default rate", value: defaultRate ? `${defaultRate.rate}%` : "—", sub: defaultRate ? defaultRate.code : "none chosen", tone: defaultRate ? "accent" : "neutral", muted: !defaultRate },
        ]}
      />

      <DocListToolbar
        action="/finance/tax-rates"
        q={searchText}
        hidden={{ status: statusFilter !== "all" ? statusFilter : "" }}
        clearHref={listHref(statusFilter, "")}
        label="Search tax rates"
        placeholder="Search name or code"
        phonePlaceholder="Search tax rates"
        navLabel="Show tax rates"
        tabs={[
          { key: "all", label: "All" },
          { key: "active", label: "Active" },
          { key: "inactive", label: "Not in use" },
        ].map((t) => ({
          ...t,
          href: listHref(t.key, searchText),
          active: statusFilter === t.key,
          count: matchingTaxRates.filter((r) => inTab(r, t.key)).length,
        }))}
        primary={<CreateTaxRateDialog action={createTaxRateAction} triggerClassName="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold" />}
        phonePrimary={<CreateTaxRateDialog action={createTaxRateAction} triggerClassName="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold" />}
      />

      <DataTable stickyHeader
        rows={filteredTaxRates}
        getRowKey={(rate) => rate.id}
        empty={
          q || statusFilter !== "all" ? (
            <>No tax rates match. <a href="/finance/tax-rates" className="text-[var(--accent)] hover:underline">Show all tax rates</a></>
          ) : (
            "No tax rates yet. Add VAT or any other tax you charge or pay."
          )
        }
        columns={[
          {
            key: "code",
            header: "Code",
            cell: (rate) => <span className="mono font-semibold text-[var(--ink)]">{rate.code}</span>,
          },
          {
            key: "name",
            header: "Name",
            className: "font-medium text-[var(--ink)]",
            cell: (rate) => rate.name,
          },
          {
            key: "sales",
            header: "On sales",
            cell: (rate) => yesNo(rate.appliesToSales),
          },
          {
            key: "purchases",
            header: "On purchases",
            cell: (rate) => yesNo(rate.appliesToPurchases),
          },
          {
            key: "status",
            header: "Status",
            cell: (rate) => statusBadges(rate),
          },
          {
            key: "rate",
            header: "Rate",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
            cell: (rate) => `${rate.rate}%`,
          },
        ]}
        actions={renderRateActions}
        renderMobileCard={(rate) => (
          <div className="relative px-4 py-3 pr-14">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">
                <span className="mono">{rate.code}</span> {rate.name}
              </p>
              <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{rate.rate}%</p>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
              <p className="text-[var(--ink-muted)]">{usedOn(rate) ? `On ${usedOn(rate)}` : "Not charged on anything"}</p>
              {statusBadges(rate)}
            </div>
            <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderRateActions(rate)}</div>
          </div>
        )}
      />
    </section>
  );
}
