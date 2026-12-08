// The whole segment reads the live session (requireOrgSession here and in nested
// layouts), so no page beneath it may be prerendered at build time — the build
// crashes on it. Covers every page in this segment in one place.
export const dynamic = "force-dynamic";

import { ClientOnlySidebar } from "@/components/layout/ClientOnlySidebar";
import { FlashToast } from "@/components/ui/FlashToast";
import { CommandPalette } from "@/components/command-palette/CommandPalette";
import { PopupMenuDismiss } from "@/components/shared/PopupMenuDismiss";
import { BottomNav } from "@/components/layout/BottomNav";
import { Header } from "@/components/layout/Header";
import { PageThemeHeader } from "@/components/layout/PageThemeHeader";
import { QuickActionFAB } from "@/components/layout/QuickActionFAB";
import type { FabAction } from "@/components/layout/QuickActionFAB";
import { JobStatus, Prisma, PurchaseOrderStatus, PurchaseRequestStatus } from "@prisma/client";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { routeLabel } from "@/lib/nav/registry";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { cache } from "react";
import type { Metadata } from "next";
import { SiteBrandProvider } from "@/components/layout/SiteBrand";
import { EIS_ORG_ID, EIS_ORG_NAME } from "@/lib/org";
import { checkIsPlatformAdmin } from "@/lib/platform-admin";
import { readImpersonation, IMPERSONATION_MAX_AGE_MS } from "@/lib/platform/impersonation";
import { ImpersonationBanner } from "@/components/layout/ImpersonationBanner";
import { getOrgModules } from "@/lib/module-access";
import { getActiveAnnouncements } from "@/lib/announcements";
import { AnnouncementBanner } from "@/components/shared/AnnouncementBanner";
import { IdleLogout } from "@/components/shared/IdleLogout";
import Link from "next/link";

// Once signed in, the brand follows the account, not the address: Eagle Info's
// own staff see Eagle Info Solutions on app.* too, and every other business
// sees Duukar on care.* too. Signed-out pages still go by the host (root
// layout). Cached so the metadata and the layout share one session lookup.
const orgSession = cache(requireOrgSession);

export async function generateMetadata(): Promise<Metadata> {
  const { orgId } = await orgSession();
  const name = orgId === EIS_ORG_ID ? EIS_ORG_NAME : "Duukar";
  return { title: { absolute: name, template: `%s | ${name}` }, appleWebApp: { capable: true, title: name, statusBarStyle: "black" } };
}
import { ConnectionGuard } from "@/components/layout/ConnectionGuard";
import { PageTranslator } from "@/components/layout/PageTranslator";
import { TECH_COST_DUE_STATUSES } from "@/lib/finance/payables";
import { branchWhere } from "@/lib/branches/scope";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // requireOrgSession already fetched the org (name + billing fields) — reuse it
  // instead of a second organization.findUnique on every page load.
  const { session, user, orgId, org } = await orgSession();

  const isPlatformAdmin = checkIsPlatformAdmin(user.email);

  // ── Billing enforcement ───────────────────────────────────────────────────
  // One definition of "read-only", the one every write is checked against
  // (lib/billing-access.ts), so the banner and the refusals always agree.
  // Nothing here changes the organisation's plan: this is a render.
  const isSuspended = org.access.isSuspended;
  const now = new Date();

  // Read-only mode: allow navigation + downloads. Mutations are blocked server-side.
  // Trial-expiry reminders (14/7/3/1 days) are sent reliably by the
  // /api/cron/subscription-lifecycle cron, not from this render path.

  // The sidebar counts follow the person's branch, as the lists they open do.
  const branch = branchWhere(user);

  const paymentWhere: Prisma.JobWhereInput = {
    orgId,
    ...branch,
    // Technician cost due, by the Payables rule (lib/finance/payables.ts):
    // from Ready for pickup on, with a cost set, not yet paid in full.
    repairPath: "EXTERNAL" as const,
    externalPaid: false,
    status: { in: [...TECH_COST_DUE_STATUSES] },
    OR: [{ externalTechFee: { gt: 0 } }, { externalTechBill: { gt: 0 } }],
  };

  const receivedWhere: Prisma.JobWhereInput =
    user.role === "TECHNICIAN_EXTERNAL" || user.role === "TECHNICIAN_INTERNAL"
      ? { orgId, ...branch, status: "RECEIVED" as JobStatus, assignedToId: session.user.id }
      : { orgId, ...branch, status: "RECEIVED" as JobStatus };

  const canViewProcurement = ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS"].includes(user.role);
  const purchaseRequestAttentionWhere: Prisma.PurchaseRequestWhereInput = {
    orgId,
    ...branch,
    status: PurchaseRequestStatus.SUBMITTED,
  };
  const purchaseOrderAttentionWhere: Prisma.PurchaseOrderWhereInput = {
    orgId,
    ...branch,
    status: { in: [PurchaseOrderStatus.ORDERED, PurchaseOrderStatus.PARTIAL] },
    OR: [
      { status: PurchaseOrderStatus.PARTIAL },
      { expectedAt: { lt: now } },
    ],
  };

  const [
    lowStockCount,
    paymentFollowupCount,
    receivedJobsCount,
    pendingRequestsCount,
    openComplaintsCount,
    purchaseRequestAttentionCount,
    purchaseOrderAttentionCount,
    enabledModules,
    announcements,
  ] = await Promise.all([
    // Low-stock badge count: qtyOnHand <= reorderLevel (a column-to-column compare
    // Prisma count() can't express) — done in SQL so we return one number, not rows.
    prisma.$queryRaw<Array<{ c: number | bigint }>>`
      SELECT COUNT(*) AS c FROM "Part"
      WHERE "orgId" = ${orgId} AND "isActive" = TRUE AND "qtyOnHand" <= "reorderLevel"
    `.then((rows) => Number(rows?.[0]?.c ?? 0)).catch(() => 0),
    (can.reviewExternalBills(user) || can.approveInvoices(user)) ? prisma.job.count({ where: paymentWhere }) : Promise.resolve(0),
    prisma.job.count({ where: receivedWhere }),
    canOpenPage("/intake", user)
      ? prisma.repairRequest.count({ where: { orgId, ...branch, requestStatus: { in: ["PENDING_FRONT_DESK", "PENDING_INTAKE"] } } }).catch(() => 0)
      : Promise.resolve(0),
    (async () => {
      if (!["ADMIN", "MANAGER", "TECH_MANAGER", "OPS"].includes(user.role)) return 0;
      try {
        // Guard: complaint model may be absent if Prisma client is a stale hot-reload cache
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const model = (prisma as any).complaint;
        if (!model?.count) return 0;
        return await model.count({ where: { orgId, ...branch, status: { in: ["RECEIVED", "ACKNOWLEDGED", "INVESTIGATING"] } } });
      } catch { return 0; }
    })(),
    canViewProcurement
      ? prisma.purchaseRequest.count({ where: purchaseRequestAttentionWhere }).catch(() => 0)
      : Promise.resolve(0),
    canViewProcurement
      ? prisma.purchaseOrder.count({ where: purchaseOrderAttentionWhere }).catch(() => 0)
      : Promise.resolve(0),
    getOrgModules(orgId),
    getActiveAnnouncements(now),
  ]);

  const procurementAttentionCount = purchaseRequestAttentionCount + purchaseOrderAttentionCount;

  // Non-null only while a platform admin is viewing someone else's workspace.
  const impersonating = await readImpersonation(user.email);

  return (
    // The banner sits ABOVE the flex row, not inside it. Inside, it became a
    // flex item beside the sidebar and painted a full-height column.
    <SiteBrandProvider site={orgId === EIS_ORG_ID ? "care" : "app"}>
      {impersonating ? (
        <ImpersonationBanner
          orgName={org.name}
          startedAt={impersonating.startedAt}
          maxAgeMs={IMPERSONATION_MAX_AGE_MS}
        />
      ) : null}
    <div className="min-h-dvh overflow-x-clip md:flex md:h-screen md:overflow-hidden">
      <IdleLogout />
      <ClientOnlySidebar
        role={user.role}
        permissions={user.permissions}
        isPlatformAdmin={isPlatformAdmin}
        enabledModules={enabledModules}
        locale={org?.locale}
        orgName={org?.name}
        badges={{
          receivedJobs: receivedJobsCount,
          inventory: lowStockCount,
          procurement: procurementAttentionCount,
          purchaseRequests: purchaseRequestAttentionCount,
          purchaseOrders: purchaseOrderAttentionCount,
          paymentFollowups: paymentFollowupCount,
          pendingRequests: pendingRequestsCount,
          complaints: openComplaintsCount,
        }}
      />
      <div className="relative flex min-h-screen min-w-0 flex-1 flex-col overflow-x-clip md:h-full md:min-h-0">
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(201, 162, 39,0.06),transparent_50%),radial-gradient(ellipse_at_bottom_left,rgba(201, 162, 39,0.04),transparent_40%)]" />
        <Header userName={user.name} userEmail={user.email} role={user.role} permissions={user.permissions} isPlatformAdmin={isPlatformAdmin} orgName={org?.name ?? null} />
        <main className="fade-in flex-1 overflow-x-hidden px-4 pb-[var(--mobile-shell-bottom)] pt-[var(--mobile-shell-top)] md:min-h-0 md:overflow-y-auto md:px-6 md:pb-8">
          <div className="calm-scope mobile-page-shell mx-auto w-full max-w-lg md:max-w-[1240px] md:space-y-5 xl:max-w-[1360px]">
            {/* PageThemeHeader:
                • Mobile root pages (/dashboard, /jobs, /finance, /reports, /more):
                  hidden — each has its own custom native header
                • Mobile sub-pages (/jobs/:id, /settings/…, etc.):
                  shows back arrow + page title
                • Desktop: always shows the full card with role badge
            */}
            <PageThemeHeader role={user.role} permissions={user.permissions} />
            {isSuspended ? (
              <div className="panel-shadow rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-amber-50">Workspace is read-only until billing is restored.</p>
                  {can.viewBilling(user) ? (
                    <Link
                      href="/settings/billing?suspended=1"
                      className="inline-flex rounded-lg border border-amber-500/30 bg-black/20 px-3 py-1.5 text-xs font-semibold text-amber-50 hover:bg-black/30"
                    >
                      Open Billing
                    </Link>
                  ) : (
                    <span className="text-xs font-semibold text-amber-50">Ask an administrator to restore billing.</span>
                  )}
                </div>
                <p className="mt-1 text-xs text-amber-100/90">Admins can still record payments to recover revenue.</p>
              </div>
            ) : null}
            <AnnouncementBanner announcements={announcements} />
            <FlashToast />
            <ConnectionGuard />
            <PageTranslator locale={org?.locale} />
            {children}
          </div>
        </main>
      </div>
      <BottomNav
        role={user.role}
        permissions={user.permissions}
        enabledModules={enabledModules}
        locale={org?.locale}
        badges={{
          receivedJobs: receivedJobsCount,
          inventory: lowStockCount,
          procurement: procurementAttentionCount,
          purchaseRequests: purchaseRequestAttentionCount,
          purchaseOrders: purchaseOrderAttentionCount,
          paymentFollowups: paymentFollowupCount,
          pendingRequests: pendingRequestsCount,
          complaints: openComplaintsCount,
        }}
      />
      {/* Desktop-only FAB (hidden on mobile). Mobile: New Job lives in the home
          Quick Actions tiles + the Jobs list header — no floating FAB, no AI blob. */}
      <div className="hidden lg:block">
        <QuickActionFAB actions={isSuspended ? [] : buildFabActions(user)} />
      </div>
      <CommandPalette role={user.role} />
      <PopupMenuDismiss />
    </div>
    </SiteBrandProvider>
  );
}

// ── FAB — single context-aware primary action (industry standard) ─────────────
// Industry standard: ONE FAB = ONE primary action for the current screen.
// The home Quick Actions grid already covers the full set; the FAB is a
// shortcut to the most logical action per context.

function buildFabActions(user: { role: string; permissions?: string[] }): FabAction[] {
  const u = user as Parameters<typeof can.createJob>[0];
  if (!can.createJob(u)) return [];
  return [{
    label: routeLabel("/jobs/new"),
    href: "/jobs/new",
    color: "bg-[var(--accent)]",
    icon: (
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="black"
        strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <line x1="12" y1="5" x2="12" y2="19"/>
        <line x1="5"  y1="12" x2="19" y2="12"/>
      </svg>
    ),
  }];
}
