import "server-only";

import { redirect } from "next/navigation";
import type { OrgModule } from "@prisma/client";

import { getOrgModules } from "@/lib/module-access";

/**
 * The portal follows the business's module switches (owner 2026-12-08,
 * finding 64): with Jobs off there are no repairs or repair requests, with
 * Invoicing off no invoices, quotations, receipts or statements, with
 * Complaints off no complaints. Pages redirect, routes and actions refuse.
 */
export type PortalSection = "repairs" | "documents" | "complaints";

export const PORTAL_SECTION_MODULE: Record<PortalSection, OrgModule> = {
  repairs: "JOBS",
  documents: "INVOICING",
  complaints: "COMPLAINTS",
};

/** The sections this business's portal shows. */
export async function portalSections(orgId: string): Promise<Set<PortalSection>> {
  const modules = await getOrgModules(orgId);
  const on = new Set<PortalSection>();
  for (const [section, module] of Object.entries(PORTAL_SECTION_MODULE) as [PortalSection, OrgModule][]) {
    if (modules.has(module)) on.add(section);
  }
  return on;
}

export async function portalSectionOn(orgId: string, section: PortalSection): Promise<boolean> {
  return (await getOrgModules(orgId)).has(PORTAL_SECTION_MODULE[section]);
}

/** For a portal page: back to the dashboard when its section is switched off. */
export async function requirePortalSection(orgId: string, section: PortalSection): Promise<Set<PortalSection>> {
  const on = await portalSections(orgId);
  if (!on.has(section)) redirect("/portal/dashboard");
  return on;
}

/** For a portal route: a 404, as for anything else the portal does not show. */
export async function portalSectionDenied(orgId: string, section: PortalSection): Promise<Response | null> {
  if (await portalSectionOn(orgId, section)) return null;
  return new Response("Not found", { status: 404 });
}
