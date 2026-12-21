// Reads the live session and org-scoped rows, so it is never prerendered.
export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { flash, flashError } from "@/lib/flash";
import { pageAdmits } from "@/lib/nav/page-guards";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { prisma } from "@/lib/prisma";
import { cleanKitParts, MAX_KIT_PARTS, priceFromInput } from "@/lib/trades/price-list";
import { starterPriceItems, tradeWorkspace } from "@/lib/trades/workspace";
import { formatMoney } from "@/lib/currency";

/**
 * A business's price list (trade workspaces): the services it charges for and
 * the kits it sells, made of its own stock items. Both add lines to a
 * quotation, which becomes the invoice as before; a kit's stock items keep
 * their stock link, so stock and costs follow the sale.
 */

const PATH = "/settings/price-list";
const BLANK_ROWS = 3;

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";

async function adminSession() {
  const session = await requireOrgSession();
  if (!pageAdmits("/settings/price-list", session.user)) redirect("/settings");
  // Read-only, suspended and impersonated sessions change nothing (lib/session.ts).
  assertOrgCanMutate({ access: session.org.access, userRole: session.user.role, userAccessMode: session.user.accessMode, kind: "GENERAL" });
  return session;
}

async function saveServicesAction(formData: FormData) {
  "use server";
  const { user, orgId } = await adminSession();
  const existing = await prisma.orgPriceItem.findMany({ where: { orgId, kind: "SERVICE" }, select: { id: true } });
  const known = new Set(existing.map((r) => r.id));
  const count = Math.min(Number(formData.get("count") ?? 0) || 0, 200);

  const updates: { id: string; name: string; unit: string | null; price: number | null; position: number; remove: boolean }[] = [];
  const creates: { name: string; unit: string | null; price: number | null; position: number }[] = [];
  for (let i = 0; i < count; i++) {
    const id = String(formData.get(`id_${i}`) ?? "");
    const name = String(formData.get(`name_${i}`) ?? "").trim().slice(0, 80);
    const unit = String(formData.get(`unit_${i}`) ?? "").trim().slice(0, 30) || null;
    const price = priceFromInput(String(formData.get(`price_${i}`) ?? ""));
    if (price === "invalid") redirect(flashError(PATH, `The price for ${name || "a new service"} is not a number.`));
    const remove = formData.get(`remove_${i}`) === "on";
    if (id && known.has(id)) updates.push({ id, name, unit, price, position: i, remove: remove || !name });
    else if (name && !remove) creates.push({ name, unit, price, position: i });
  }

  await prisma.$transaction([
    ...updates.map((u) =>
      u.remove
        ? prisma.orgPriceItem.deleteMany({ where: { id: u.id, orgId } })
        : prisma.orgPriceItem.updateMany({ where: { id: u.id, orgId }, data: { name: u.name, unit: u.unit, price: u.price, position: u.position } }),
    ),
    ...(creates.length > 0
      ? [prisma.orgPriceItem.createMany({ data: creates.map((c) => ({ ...c, orgId, kind: "SERVICE" })) })]
      : []),
  ]);
  await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Organization", entityId: orgId, action: "ORG_PRICE_LIST_SAVED", summary: "Price list services saved" });
  revalidatePath(PATH);
  redirect(flash(PATH, "Services saved"));
}

async function saveKitAction(formData: FormData) {
  "use server";
  const { user, orgId } = await adminSession();
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim().slice(0, 80);
  if (!name) redirect(flashError(PATH, "A kit needs a name."));
  const ownParts = new Set(
    (await prisma.part.findMany({ where: { orgId, isActive: true }, select: { id: true } })).map((p) => p.id),
  );
  const parts = cleanKitParts(
    Array.from({ length: MAX_KIT_PARTS }, (_, i) => ({
      partId: String(formData.get(`part_${i}`) ?? ""),
      qty: String(formData.get(`qty_${i}`) ?? ""),
    })),
    ownParts,
  );
  if (formData.get("remove") === "on" && id) {
    await prisma.orgPriceItem.deleteMany({ where: { id, orgId, kind: "KIT" } });
  } else if (id) {
    await prisma.orgPriceItem.updateMany({ where: { id, orgId, kind: "KIT" }, data: { name, kitParts: parts } });
  } else {
    const last = await prisma.orgPriceItem.count({ where: { orgId } });
    await prisma.orgPriceItem.create({ data: { orgId, name, kind: "KIT", kitParts: parts, position: last } });
  }
  await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Organization", entityId: orgId, action: "ORG_PRICE_LIST_SAVED", summary: `Kit saved: ${name}` });
  revalidatePath(PATH);
  redirect(flash(PATH, `${name} saved`));
}

async function addStarterAction() {
  "use server";
  const { user, orgId, org } = await adminSession();
  const any = await prisma.orgPriceItem.count({ where: { orgId } });
  if (any === 0) {
    const rows = starterPriceItems(org.tradeKey);
    if (rows.length > 0) await prisma.orgPriceItem.createMany({ data: rows.map((r) => ({ ...r, orgId })) });
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "Organization", entityId: orgId, action: "ORG_PRICE_LIST_SAVED", summary: "Starter price list added" });
  }
  revalidatePath(PATH);
  redirect(flash(PATH, "Your trade's starter list is added. Fill in your prices."));
}

export default async function PriceListPage() {
  const { user, orgId, org } = await requireOrgSession();
  // Repair has no trade price list: its quotations stay as they were.
  if (org.tradeKey === "repair") redirect("/settings");
  // An example from the business's own trade, or none.
  const kitExample = ({ installer: "a solar kit", signs: "a signboard with its stand", equipment: "a service kit", garage: "a service kit", printing: "a branded merchandise pack" } as Record<string, string>)[org.tradeKey] ?? null;
  if (!pageAdmits("/settings/price-list", user)) redirect("/settings");

  const [items, parts] = await Promise.all([
    prisma.orgPriceItem.findMany({ where: { orgId, isActive: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
    prisma.part.findMany({ where: { orgId, isActive: true }, orderBy: { name: "asc" }, take: 500, select: { id: true, name: true, sku: true, sellingPrice: true } }),
  ]);
  const services = items.filter((i) => i.kind === "SERVICE");
  const kits = items.filter((i) => i.kind === "KIT");
  const priceOf = new Map(parts.map((p) => [p.id, p.sellingPrice ? Number(p.sellingPrice) : 0]));
  const hasStarter = Boolean(tradeWorkspace(org.tradeKey));
  const serviceRows = [...services.map((s) => ({ id: s.id, name: s.name, unit: s.unit ?? "", price: s.price ? String(Number(s.price)) : "" })), ...Array.from({ length: BLANK_ROWS }, () => ({ id: "", name: "", unit: "", price: "" }))];

  return (
    <section className="max-w-4xl space-y-4">
      {items.length === 0 && hasStarter ? (
        <form action={addStarterAction} className={cardClass}>
          <p className={cardHead}>Start from your trade</p>
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">Add the services and kits most businesses in your trade charge for, then fill in your own prices.</p>
            <SubmitButton pendingLabel="Adding">Add the starter list</SubmitButton>
          </div>
        </form>
      ) : null}

      <form action={saveServicesAction} className={cardClass}>
        <p className={cardHead}>Services</p>
        <div className="space-y-3 px-4 py-3">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            Each service can be added to a quotation in one click, at the price set here. Leave a price empty to type it on the quotation.
          </p>
          <input type="hidden" name="count" value={serviceRows.length} />
          <div className="hidden grid-cols-[1fr_9rem_9rem_4.5rem] gap-2 text-[0.75rem] font-semibold text-[var(--ink-muted)] md:grid">
            <span>Service</span>
            <span>Per</span>
            <span>Price ({org.baseCurrency})</span>
            <span>Remove</span>
          </div>
          {serviceRows.map((row, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 border-b border-[var(--line)] pb-3 md:grid-cols-[1fr_9rem_9rem_4.5rem] md:border-0 md:pb-0">
              <input type="hidden" name={`id_${i}`} value={row.id} />
              <input name={`name_${i}`} defaultValue={row.name} maxLength={80} placeholder={row.id ? "" : "New service"} aria-label={`Service ${i + 1}`} className={`${field} col-span-2 md:col-span-1`} />
              <input name={`unit_${i}`} defaultValue={row.unit} maxLength={30} placeholder="visit, piece" aria-label={`Service ${i + 1} per`} className={field} />
              <input name={`price_${i}`} defaultValue={row.price} inputMode="decimal" aria-label={`Service ${i + 1} price`} className={field} />
              {row.id ? (
                <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                  <input type="checkbox" name={`remove_${i}`} /> Remove
                </label>
              ) : (
                <span />
              )}
            </div>
          ))}
          <div className="flex">
            <SubmitButton pendingLabel="Saving">Save services</SubmitButton>
          </div>
        </div>
      </form>

      <div className={cardClass}>
        <p className={cardHead}>Kits</p>
        <div className="space-y-4 px-4 py-3">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            A kit is a set of your stock items sold together{kitExample ? `, such as ${kitExample}` : ""}. On a quotation it adds each item at its selling price, so stock and the invoice follow as with any item.
          </p>
          {parts.length === 0 ? (
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">Add your stock items in Inventory first, then build kits from them here.</p>
          ) : null}
          {[...kits, null].map((kit, k) => {
            const kitParts = kit ? cleanKitParts((kit.kitParts as { partId: string; qty: number }[] | null) ?? [], new Set(priceOf.keys())) : [];
            const total = kitParts.reduce((sum, p) => sum + (priceOf.get(p.partId) ?? 0) * p.qty, 0);
            return (
              <form key={kit?.id ?? `new-${k}`} action={saveKitAction} className="space-y-2 rounded-lg border border-[var(--line)] p-3">
                <input type="hidden" name="id" value={kit?.id ?? ""} />
                <div className="flex flex-wrap items-center gap-2">
                  <input name="name" defaultValue={kit?.name ?? ""} maxLength={80} placeholder="New kit" aria-label="Kit name" className={`${field} max-w-xs`} />
                  {kit ? <span className="text-[0.8125rem] text-[var(--ink-muted)]">Sells for {formatMoney(total, org.baseCurrency)} at today&apos;s prices</span> : null}
                </div>
                {parts.length > 0 ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {Array.from({ length: MAX_KIT_PARTS }, (_, i) => (
                      <div key={i} className="grid grid-cols-[1fr_5rem] gap-2">
                        <select name={`part_${i}`} defaultValue={kitParts[i]?.partId ?? ""} aria-label={`Kit item ${i + 1}`} className={field}>
                          <option value="">No item</option>
                          {parts.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}{p.sku ? ` (${p.sku})` : ""}</option>
                          ))}
                        </select>
                        <input name={`qty_${i}`} type="number" min={1} defaultValue={kitParts[i]?.qty ?? 1} aria-label={`Kit item ${i + 1} quantity`} className={field} />
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="flex items-center gap-3">
                  {kit ? (
                    <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                      <input type="checkbox" name="remove" /> Remove kit
                    </label>
                  ) : null}
                  <SubmitButton variant="secondary" pendingLabel="Saving">{kit ? "Save kit" : "Add kit"}</SubmitButton>
                </div>
              </form>
            );
          })}
        </div>
      </div>
    </section>
  );
}
