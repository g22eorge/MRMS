import { can } from "@/lib/permissions";
export const dynamic = "force-dynamic";


import { Suspense } from "react";

import { AskDuukarLine, AskDuukarLineLoading } from "@/components/dashboard/AskDuukarLine";
import { PlanLimitLine } from "@/components/dashboard/PlanLimitLine";
import { MyProgress } from "@/components/dashboard/MyProgress";
import { OnboardingChecklist } from "@/components/dashboard/OnboardingChecklist";
import { getOnboardingStatus } from "@/lib/onboarding-checklist";
import { AdminDashboard } from "./sections/AdminDashboard";
import { ExternalTechDashboard } from "./sections/ExternalTechDashboard";
import { FinanceDashboard } from "./sections/FinanceDashboard";
import { FrontDeskDashboard } from "./sections/FrontDeskDashboard";
import { TechBenchDashboard } from "./sections/TechBenchDashboard";
import { ManagerDashboard } from "./sections/ManagerDashboard";
import { OpsDashboard } from "./sections/OpsDashboard";
import { SalesDashboard } from "./sections/SalesDashboard";
import { SalesPosDashboard } from "./sections/SalesPosDashboard";
import {
  SalesCorporateDashboard,
  SalesManagerDashboard,
  SalesRetailDashboard,
} from "./sections/SalesRoleDashboards";
import { SystemOverviewDashboard } from "./sections/SystemOverviewDashboard";
import { TechFieldDashboard } from "./sections/TechFieldDashboard";
import { TechManagerDashboard } from "./sections/TechManagerDashboard";
import { WorkspaceDashboard } from "./sections/WorkspaceDashboard";
import type { PeriodFilters } from "./sections/data";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { getOrgModules } from "@/lib/module-access";
import { canFollow } from "@/lib/nav/page-guards";
import { requireOrgSession } from "@/lib/org-context";
import { resolveBranchView } from "@/lib/reports/branch-view";
import { fillMyProgressSlot } from "./sections/my-progress-slot";
import { readFailed } from "@/lib/read-failed";

type SearchParams = PeriodFilters;

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { session, user, orgId, org } = await requireOrgSession();
  const permissionUser = { role: user.role, permissions: user.permissions };
  const filters = await searchParams;
  const period: "month" | "year" = filters.period === "year" ? "year" : "month";
  // ADR-012: a person limited to a branch sees that branch's figures; anyone
  // else sees every branch, or the one picked with ?branch=<id> (checked here).
  const branchView = await resolveBranchView(orgId, user, filters.branch);
  const branch = branchView.where;
  const pickedBranch = branchView.picked;
  // requireOrgSession guarantees a real orgId (a user without one is sent to
  // onboarding, a platform admin to the platform console). The old
  // `user.orgId ?? ""` fallbacks below scoped every query to the empty string,
  // which silently returned nothing rather than failing.

  // One dashboard design language: `calm-scope` remaps the app tokens
  // (--panel/--ink/--line/--accent…) to the shared --dc-* "calm" palette that
  // AdminDashboard already speaks, so every role dashboard renders on the same
  // flat, soft-bordered surface instead of the older crisper panel look. Same
  // mechanism the job-detail page uses (.jobdetail-cal). Structural layout stays
  // role-specific; only the visual vocabulary converges.
  // These roles' dashboards are built from repair jobs. In a business without
  // the repair module they would be a wall of zeros linking to pages the module
  // gate bounces, so such a business gets a neutral page listing what the
  // person can open. Admin, finance and the sales roles have dashboards that
  // already stand without repairs.
  const enabledModules = await getOrgModules(orgId);
  const REPAIR_DASHBOARD_ROLES = new Set([
    "TECHNICIAN_EXTERNAL", "TECHNICIAN_INTERNAL", "TECH_MANAGER", "TECH_FIELD",
    "OPS", "FRONT_DESK", "INTAKE", "MANAGER",
  ]);
  // These dashboards are nothing but totals, so a person whose financials are
  // hidden (ADR-016) gets the neutral page; the others leave their totals out.
  const MONEY_DASHBOARD_ROLES = new Set(["FINANCE", "SALES", "SALES_MANAGER"]);
  const money = can.viewTotals(permissionUser);
  const content = (() => {
    if ((!enabledModules.has("JOBS") && REPAIR_DASHBOARD_ROLES.has(user.role)) || (!money && MONEY_DASHBOARD_ROLES.has(user.role))) {
      return (
        <WorkspaceDashboard
          userId={session.user.id}
          orgId={orgId}
          userName={user.name}
          role={user.role}
          permissions={user.permissions ?? []}
          enabledModules={enabledModules as Set<string>}
          branch={branch}
        />
      );
    }
    switch (user.role) {
      case "TECHNICIAN_EXTERNAL":
        return <ExternalTechDashboard userId={session.user.id} orgId={orgId} period={period} filters={filters} branch={branch} pickedBranch={pickedBranch} />;

      case "TECHNICIAN_INTERNAL":
        return <TechBenchDashboard userId={session.user.id} orgId={orgId} userName={user.name} permissionUser={permissionUser} branch={branch} />;

      case "TECH_MANAGER":
        return <TechManagerDashboard orgId={orgId} branch={branch} money={money} />;

      case "ADMIN":
        return <AdminDashboard userName={user.name} orgId={orgId} permissionUser={permissionUser} branch={branch} />;

      case "OPS":
        return <OpsDashboard money={money} orgId={orgId} period={period} filters={filters} branch={branch} pickedBranch={pickedBranch} />;

      case "FRONT_DESK":
      case "INTAKE":
        return <FrontDeskDashboard orgId={orgId} userName={user.name} permissionUser={permissionUser} branch={branch} />;

      case "MANAGER":
        return <ManagerDashboard orgId={orgId} branch={branch} money={money} />;

      case "FINANCE":
        return <FinanceDashboard orgId={orgId} branch={branch} />;

      case "SALES":
        return <SalesDashboard userId={user.id} orgId={orgId} branch={branch} viewer={{ role: user.role, permissions: user.permissions ?? [] }} />;

      case "SALES_MANAGER":
        return <SalesManagerDashboard orgId={orgId} branch={branch} />;

      case "SALES_CORPORATE":
        return <SalesCorporateDashboard userId={session.user.id} orgId={orgId} branch={branch} />;

      case "SALES_RETAIL":
        return <SalesRetailDashboard userId={session.user.id} orgId={orgId} branch={branch} />;

      case "SALES_POS":
        return <SalesPosDashboard userId={session.user.id} orgId={orgId} branch={branch} />;

      case "TECH_FIELD":
        return <TechFieldDashboard userId={session.user.id} orgId={orgId} branch={branch} />;

      default:
        return <SystemOverviewDashboard orgId={orgId} branch={branch} />;
    }
  })();

  // First-run guidance. Derived from real data and self-retiring (all steps done,
  // or org older than 30 days), so it never needs dismissing and costs an
  // established workspace nothing.
  const onboarding = orgId ? await getOnboardingStatus(orgId, { role: user.role, permissions: user.permissions ?? [] }).catch(readFailed("(app)/dashboard/page.tsx", null)) : null;

  // Under each dashboard's greeting (sections/my-progress-slot.tsx): the
  // setup steps still to do, the Ask Duukar line and, for everyone but an
  // outside technician, their own leads and targets.
  fillMyProgressSlot(
    <>
      {onboarding ? <OnboardingChecklist status={onboarding} /> : null}
      {enabledModules.has("REPORTS") && canFollow("/ai-insights", permissionUser) ? (
        <Suspense fallback={<AskDuukarLineLoading />}>
          <AskDuukarLine
            orgId={orgId}
            modules={enabledModules as Set<string>}
            branch={branch}
            viewer={permissionUser}
            askStepOpen={Boolean(onboarding?.show && onboarding.steps.some((step) => step.id === "ask" && !step.done))}
          />
        </Suspense>
      ) : null}
      {user.role !== "TECHNICIAN_EXTERNAL" ? (
        <MyProgress orgId={orgId} userId={user.id} baseCurrency={org.baseCurrency} zone={org.timezone} />
      ) : null}
    </>,
  );

  return (
    <div className="calm-scope">
      {branchView.showPicker ? (
        <div className="mb-3 flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={pickedBranch} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="mb-3 text-right max-sm:text-left" />
      ) : null}
      {user.role === "ADMIN" && enabledModules.has("JOBS") && !org.access.isSuspended ? (
        <Suspense fallback={null}>
          <PlanLimitLine orgId={orgId} kind="jobs" seePlans className="mb-5" />
        </Suspense>
      ) : null}
      {user.role === "ADMIN" && enabledModules.has("INVOICING") && !org.access.isSuspended ? (
        <Suspense fallback={null}>
          <PlanLimitLine orgId={orgId} kind="documents" seePlans className="mb-5" />
        </Suspense>
      ) : null}
      {content}
    </div>
  );
}
