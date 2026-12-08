import { pageAdmits } from "@/lib/nav/page-guards";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { branchChoiceFor, branchForNewRecord, branchLimit } from "@/lib/branches/scope";
import { formatMoney } from "@/lib/currency";
import { formatEATDateTime } from "@/lib/date-eat";
import { startOfDayIn } from "@/lib/date-ranges";
import { flash, flashError } from "@/lib/flash";
import { assertModule } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { loadOrgZone } from "@/lib/org-zone";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { countTill, expectedCash, openTill, setTillAside, startTill, tillFigures } from "@/lib/pos/till-count";

export const dynamic = "force-dynamic";

/**
 * The daily till count (owner 2026-12-08, review finding 39). Open the till
 * with the float, take cash all day, count it at the end. The page shows what
 * should be there and keeps the count for managers.
 */

const card = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const head = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field = "w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)] tabular-nums";
const label = "mb-1 block text-xs font-semibold text-[var(--ink-muted)]";

/** The signed-in person, allowed at the till, and the branch they are counting. */
async function tillActor(chosenBranch: string | null, write: boolean) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "POS");
  if (!pageAdmits("/pos/till", user)) redirect("/dashboard");
  if (write) assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  const branchId = await branchForNewRecord(prisma, orgId, { branchId: branchChoiceFor(user, chosenBranch) });
  return { user, orgId, baseCurrency: org.baseCurrency, branchId };
}

const amountFrom = (fd: FormData, name: string) => Number(String(fd.get(name) ?? "").replace(/[,\s]/g, ""));
const here = (branchId: string) => `/pos/till?branch=${encodeURIComponent(branchId)}`;

async function openTillAction(fd: FormData) {
  "use server";
  const { user, orgId, branchId } = await tillActor(String(fd.get("branch") ?? "") || null, true);
  const result = await startTill(prisma, { orgId, branchId, userId: user.id, openingCash: amountFrom(fd, "openingCash") });
  revalidatePath("/pos/till");
  redirect(result.ok ? flash(here(branchId), result.message) : flashError(here(branchId), result.error));
}

async function countTillAction(fd: FormData) {
  "use server";
  const { user, orgId, baseCurrency, branchId } = await tillActor(String(fd.get("branch") ?? "") || null, true);
  const notes = String(fd.get("notes") ?? "").trim().slice(0, 500) || null;
  const counted = amountFrom(fd, "counted");
  const result = await countTill(prisma, { orgId, branchId, userId: user.id, baseCurrency, counted, notes });
  revalidatePath("/pos/till");
  if (!result.ok) redirect(flashError(here(branchId), result.error));
  const d = result.difference ?? 0;
  const words = d === 0 ? "it matches" : d > 0 ? `${formatMoney(d, baseCurrency)} over` : `${formatMoney(-d, baseCurrency)} short`;
  await writeSystemAuditEvent({
    orgId, actorUserId: user.id, entityType: "CashierShift", entityId: result.shiftId ?? "", action: "TILL_COUNTED",
    summary: `Till counted: ${formatMoney(counted, baseCurrency)} counted, ${formatMoney(result.expected ?? 0, baseCurrency)} expected, ${words}`,
  });
  // The expected figure is shown only now, after the count (blind count, owner 2026-12-08).
  redirect(flash(here(branchId), `Till counted. It should have held ${formatMoney(result.expected ?? 0, baseCurrency)}: ${words}`));
}

async function setAsideAction(fd: FormData) {
  "use server";
  const { user, orgId, branchId } = await tillActor(String(fd.get("branch") ?? "") || null, true);
  // A manager's call, not the cashier's (owner 2026-12-08, finding 54).
  if (!can.processRefunds(user)) redirect(flashError(here(branchId), "Only a manager can set a till aside."));
  const result = await setTillAside(prisma, { orgId, branchId, userId: user.id });
  if (result.ok) {
    await writeSystemAuditEvent({ orgId, actorUserId: user.id, entityType: "CashierShift", entityId: result.shiftId ?? "", action: "TILL_SET_ASIDE", summary: "Till set aside without a count" });
  }
  revalidatePath("/pos/till");
  redirect(result.ok ? flash(here(branchId), result.message) : flashError(here(branchId), result.error));
}

export default async function TillPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { user, orgId, baseCurrency, branchId } = await tillActor(sp.branch ?? null, false);
  const money = (n: number) => formatMoney(n, baseCurrency);
  const now = new Date();
  const zone = await loadOrgZone(orgId);
  const seesHistory = can.processRefunds(user);
  const seesBranches = branchLimit(user) === null;

  const [branches, shift] = await Promise.all([
    seesBranches ? prisma.branch.findMany({ where: { orgId, isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    openTill(prisma, orgId, branchId),
  ]);
  const figures = shift && seesHistory ? await tillFigures(prisma, { orgId, branchId, baseCurrency, since: shift.openedAt, until: now }) : null;
  const expected = shift && figures ? expectedCash(shift.openingCash, figures, baseCurrency) : null;
  const fromEarlierDay = shift ? shift.openedAt < startOfDayIn(now, zone) : false;

  const history = seesHistory
    ? await prisma.cashierShift.findMany({
        where: { orgId, branchId, status: { in: ["COUNTED", "NOT_COUNTED"] } },
        orderBy: { closedAt: "desc" },
        take: 30,
      })
    : [];
  const peopleIds = [...new Set([shift?.cashierId, ...history.flatMap((h) => [h.cashierId, h.closedById])].filter((id): id is string => Boolean(id)))];
  const people = new Map(
    (await prisma.user.findMany({ where: { orgId, id: { in: peopleIds } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]),
  );
  const who = (id: string | null | undefined) => (id ? people.get(id) ?? "Removed account" : "");

  return (
    <div className="space-y-4">
      <PageHeader
        title="Till count"
        description={`Open the till with the cash in it, count it at the end of the day. Cash in ${baseCurrency} only.`}
        kpis={
          // Blind count: a cashier sees what should be there only after counting.
          seesHistory && shift && figures && expected !== null
            ? [
                { label: "Opening cash", value: money(shift.openingCash) },
                { label: "Cash taken", value: money(figures.cashTaken) },
                { label: "Cash paid out", value: money(figures.cashPaidOut) },
                { label: "Should be in the till", value: money(expected), tone: "accent" },
              ]
            : undefined
        }
      />

      {seesBranches && branches.length > 1 && (
        <form className="flex items-end gap-2" action="/pos/till">
          <div>
            <label htmlFor="till-branch" className={label}>Branch</label>
            <select id="till-branch" name="branch" defaultValue={branchId} className={field}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <SubmitButton size="sm" variant="secondary">Show</SubmitButton>
        </form>
      )}

      {!shift ? (
        <section className={card}>
          <h2 className={head}>Open the till</h2>
          <form action={openTillAction} className="grid gap-3 p-4 sm:grid-cols-[220px_auto] sm:items-end">
            <input type="hidden" name="branch" value={branchId} />
            <div>
              <label htmlFor="opening-cash" className={label}>Cash in the till now</label>
              <input id="opening-cash" name="openingCash" inputMode="decimal" required defaultValue="0" className={field} />
            </div>
            <div><SubmitButton size="sm">Open the till</SubmitButton></div>
          </form>
        </section>
      ) : (
        <section className={card}>
          <h2 className={head}>
            Opened {formatEATDateTime(shift.openedAt)} by {who(shift.cashierId)}
          </h2>
          {fromEarlierDay && (
            <div className="border-b border-[var(--line)] px-4 py-3 text-sm text-[var(--ink)]">
              This till was opened on an earlier day and never counted. Count it now{seesHistory ? ", or set it aside if nobody can say what was in it" : ", or ask a manager to set it aside"}.
              {seesHistory && (
                <form action={setAsideAction} className="mt-2">
                  <input type="hidden" name="branch" value={branchId} />
                  <SubmitButton size="sm" variant="secondary">Set it aside without a count</SubmitButton>
                </form>
              )}
            </div>
          )}
          <form action={countTillAction} className="grid gap-3 p-4 sm:grid-cols-[220px_minmax(0,1fr)_auto] sm:items-end">
            <input type="hidden" name="branch" value={branchId} />
            <div>
              <label htmlFor="counted" className={label}>Cash counted</label>
              <input id="counted" name="counted" inputMode="decimal" required className={field} />
            </div>
            <div>
              <label htmlFor="till-notes" className={label}>Note (optional)</label>
              <input id="till-notes" name="notes" maxLength={500} className={field} />
            </div>
            <div><SubmitButton size="sm">Count the till</SubmitButton></div>
          </form>
        </section>
      )}

      {seesHistory && (
        <section className={card}>
          <h2 className={head}>Earlier counts</h2>
          {history.length === 0 ? (
            <p className="px-4 py-3 text-sm text-[var(--ink-muted)]">No counts yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-[var(--ink-muted)]">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Counted</th>
                    <th className="px-4 py-2 font-semibold">By</th>
                    <th className="px-4 py-2 text-right font-semibold">Opening</th>
                    <th className="px-4 py-2 text-right font-semibold">Should be</th>
                    <th className="px-4 py-2 text-right font-semibold">Counted</th>
                    <th className="px-4 py-2 text-right font-semibold">Difference</th>
                    <th className="px-4 py-2 font-semibold">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h) => {
                    const counted = h.status === "COUNTED" && h.closingCash !== null && h.expectedCash !== null;
                    const diff = counted ? (h.closingCash as number) - (h.expectedCash as number) : null;
                    return (
                      <tr key={h.id} className="border-t border-[var(--line)]">
                        <td className="px-4 py-2 whitespace-nowrap">{h.closedAt ? formatEATDateTime(h.closedAt) : ""}</td>
                        <td className="px-4 py-2">{who(h.closedById ?? h.cashierId)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(h.openingCash)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{counted ? money(h.expectedCash as number) : "Not counted"}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{counted ? money(h.closingCash as number) : ""}</td>
                        <td className={`px-4 py-2 text-right tabular-nums ${diff !== null && Math.abs(diff) > 0.005 ? "font-semibold text-[var(--danger,#b42318)]" : ""}`}>
                          {diff === null ? "" : Math.abs(diff) <= 0.005 ? "Matches" : diff > 0 ? `${money(diff)} over` : `${money(-diff)} short`}
                        </td>
                        <td className="px-4 py-2 text-[var(--ink-muted)]">{h.notes ?? ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
