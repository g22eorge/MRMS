/**
 * Which branch the Dashboard, Reports and their downloads cover for the
 * signed-in person (ADR-012).
 *
 * Someone limited to a branch always sees that branch. Anyone else sees every
 * branch, or the one they picked with `?branch=<id>`. A picked id is checked
 * against the business's own branches here; an unknown one means all
 * branches. The condition itself is `branchWhere` from lib/branches/scope.ts,
 * spread beside `orgId` in every query on a model with a `branchId`.
 */
import { branchLimit, branchWhere } from "@/lib/branches/scope";
import { prisma } from "@/lib/prisma";

export type BranchOption = { id: string; name: string };

export type BranchView = {
  /** Spread beside `orgId`: `{ branchId }` or `{}`. */
  where: { branchId?: string };
  /** The checked branch someone who sees every branch picked, else null. */
  picked: string | null;
  /** The name of the one branch the figures cover, or null for all branches. */
  branchName: string | null;
  /** True when the person is limited to a branch (no picker for them). */
  limited: boolean;
  /** Active branches, for the picker. */
  options: BranchOption[];
  /** Show the picker: no limit, and the business has more than one active branch. */
  showPicker: boolean;
  /** Show a quiet line naming the person's branch: limited, and more than one branch. */
  showLimitNote: boolean;
};

type BranchUser = { role: string; branchId?: string | null };

export async function resolveBranchView(orgId: string, user: BranchUser, rawPicked?: string | null): Promise<BranchView> {
  const branches = await prisma.branch.findMany({
    where: { orgId },
    select: { id: true, name: true, isActive: true },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
  });
  const options = branches.filter((b) => b.isActive).map(({ id, name }) => ({ id, name }));
  const limit = branchLimit(user);

  if (limit) {
    const own = branches.find((b) => b.id === limit);
    return {
      where: branchWhere(user),
      picked: null,
      branchName: own?.name ?? "Your branch",
      limited: true,
      options,
      showPicker: false,
      showLimitNote: branches.length > 1,
    };
  }

  const wanted = rawPicked?.trim() || null;
  const found = wanted ? branches.find((b) => b.id === wanted) ?? null : null;
  return {
    where: branchWhere(user, found?.id ?? null),
    picked: found?.id ?? null,
    branchName: found?.name ?? null,
    limited: false,
    // A picked branch that has since been closed stays in the list, so the
    // picker shows what the page is showing.
    options: found && !options.some((o) => o.id === found.id) ? [...options, { id: found.id, name: found.name }] : options,
    showPicker: options.length > 1,
    showLimitNote: false,
  };
}

/** The `branch=<id>` part of a link, or "" when all branches are shown. */
export function branchQuery(view: Pick<BranchView, "picked">, joiner: "&" | "?" = "&"): string {
  return view.picked ? `${joiner}branch=${encodeURIComponent(view.picked)}` : "";
}

/** The about line a download carries when it covers one branch. */
export function branchAbout(view: Pick<BranchView, "branchName">): Array<[string, string]> {
  return view.branchName ? [["Branch", view.branchName]] : [];
}

/** The pages a dashboard link may carry the branch to: they read `?branch=`. */
const PAGES_THAT_TAKE_A_BRANCH = new Set([
  "/jobs", "/reports", "/finance", "/finance/expenses", "/payables",
  "/finance/reports/cash-flow", "/finance/reports/aged-receivables",
  "/documents/invoices", "/documents/quotations", "/documents/receipts",
  "/documents/refunds", "/documents/credit-notes", "/documents/delivery-notes",
  "/sales", "/complaints", "/warranty", "/intake", "/field",
  "/inventory/purchase-requests", "/inventory/purchase-orders", "/inventory/goods-received",
  "/inventory/supplier-bills", "/inventory/supplier-credits", "/inventory/transfers", "/inventory/stock-counts",
]);

/**
 * A dashboard link that keeps the branch the dashboard covers, when it goes
 * to a page that takes one (the lists and finance pages above). Any other link, or no
 * branch, comes back unchanged. For someone limited to a branch the id is
 * their own, which those pages apply anyway.
 */
export function keepBranchLink(href: string, branch: { branchId?: string }): string {
  if (!branch.branchId) return href;
  const path = href.split("?")[0];
  if (!PAGES_THAT_TAKE_A_BRANCH.has(path)) return href;
  return `${href}${href.includes("?") ? "&" : "?"}branch=${encodeURIComponent(branch.branchId)}`;
}
