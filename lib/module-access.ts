import { unstable_cache } from "next/cache";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { OrgModule } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { ALL_MODULES } from "@/lib/module-catalog";
import { moduleOffRefusal } from "@/lib/read-only-refusal";

export * from "@/lib/module-catalog";
// Runtime enum for server consumers (module-catalog is client-safe and no
// longer re-exports it — see its header). This module is server-only
// (next/cache, next/navigation, prisma), so the value import is safe here.
export { OrgModule };

/** Cache tag for an org's module grants — revalidate this on any grant change. */
export const orgModulesTag = (orgId: string) => `org-modules:${orgId}`;

// Module grants change rarely (admin toggles), but getOrgModules runs on every
// authenticated navigation. Cache per org with a short TTL + tag revalidation so
// a toggle takes effect immediately and normal loads skip the round-trip.
function loadOrgModuleList(orgId: string): Promise<OrgModule[]> {
  return unstable_cache(
    async () => {
      // What the business chose is what it gets, on a trial too.
      //
      // A trial used to open every module, on the reasoning that a choice
      // made at signup is a guess and an under-selection is invisible. In
      // practice it put a repair workflow -- jobs, intake, technicians,
      // warranty -- in front of a clothes shop that had picked point of sale
      // and inventory, for the whole of its first month. The answer to
      // "they might not know what else exists" is the module list in
      // Settings -> Billing, where an administrator can switch on any module
      // the plan covers and is told which plan the others need
      // (setOrgModuleAction), not showing everything to everyone.
      //
      // A failed read is an error, not "every module": the page fails and is
      // retried, and nothing is cached.
      const grants = await prisma.orgModuleGrant.findMany({ where: { orgId }, select: { module: true } });
      // No grants at all means an organisation from before modules were
      // chosen at signup. Unrestricted, so nothing it uses disappears.
      return grants.length === 0 ? [...ALL_MODULES] : grants.map((g) => g.module);
    },
    ["org-modules", orgId],
    { tags: [orgModulesTag(orgId)], revalidate: 60 },
  )();
}

/** Returns the set of enabled modules for an org. */
export async function getOrgModules(orgId: string): Promise<Set<OrgModule>> {
  return new Set(await loadOrgModuleList(orgId));
}

/** Server-side guard: redirects to /dashboard if the module is not granted. */
export async function requireModule(module: OrgModule | OrgModule[]): Promise<void> {
  const { orgId } = await requireOrgSession();
  const enabled = await getOrgModules(orgId);
  // A list means any one of them will do, as in assertModule.
  if (!(Array.isArray(module) ? module : [module]).some((m) => enabled.has(m))) {
    redirect("/dashboard?blocked=module");
  }
}

/**
 * The same gate for route handlers, which answer with JSON and cannot redirect.
 *
 * The page gates stop a hidden module's address being typed. The endpoints
 * behind those pages (documents, bulk actions, exports) were reachable all the
 * same by anyone who knew the URL. Returns a 403 to send back, or null to carry
 * on. A missing orgId returns null so the route's own sign-in check answers
 * first, with its own status.
 */
export async function apiModuleDenied(
  orgId: string | null | undefined,
  module: OrgModule | OrgModule[],
): Promise<NextResponse | null> {
  if (!orgId) return null;
  const enabled = await getOrgModules(orgId);
  // A list means any one of them will do, as in assertModule.
  if ((Array.isArray(module) ? module : [module]).some((m) => enabled.has(m))) return null;
  return NextResponse.json(
    { error: "This module is not enabled for your organisation.", code: "MODULE_DISABLED" },
    { status: 403 },
  );
}

/**
 * The gate for a document that may belong to a job: the job page links to it,
 * so a business with Repairs but not Invoicing can open its own jobs' ones.
 */
export function moneyDocumentDenied(orgId: string, jobId: string | null | undefined): Promise<NextResponse | null> {
  return apiModuleDenied(orgId, jobId ? ["INVOICING", "JOBS"] : "INVOICING");
}

/**
 * The gate for server actions. A page gate hides a switched-off module, but its
 * actions are plain POST endpoints that anyone signed in can call; this refuses
 * them, with words the error pages and inline forms can show.
 */
export async function assertModule(orgId: string | null | undefined, module: OrgModule | OrgModule[]): Promise<void> {
  // A list means any one of them will do: quotations are worked on from both
  // Sales and Documents.
  const modules = Array.isArray(module) ? module : [module];
  if (!orgId) throw moduleOffRefusal(modules.join("|"));
  const enabled = await getOrgModules(orgId);
  if (!modules.some((m) => enabled.has(m))) throw moduleOffRefusal(modules.join("|"));
}
