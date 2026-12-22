/**
 * Each business's own public request form: the page a client fills in to send
 * the business a repair request, which lands in that business's Intake.
 *
 * Eagle's form is the one on care's home page. Every other business has its
 * own page at /repair/<its slug>, on the commercial site. The API files a
 * request under the business named by the page (app/api/repair-requests), so
 * one business never sees another's requests.
 *
 * The form asks about devices, so it is offered to repair businesses only; a
 * business in another trade gets no link until the form speaks its trade.
 *
 * The pure parts are here; publicRequestFormFor reads the database.
 */
import { OrgModule } from "@prisma/client";

import { getOrgModules } from "@/lib/module-access";
import { EIS_ORG_ID } from "@/lib/org";
import { linkOriginForOrg } from "@/lib/org-links";
import { prisma } from "@/lib/prisma";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { dialledPhone } from "@/lib/phone";

const DEV_ORIGIN = "http://localhost:3000";

/** The form's address, without the origin. */
export function publicRequestPath(orgId: string, slug: string): string {
  return orgId === EIS_ORG_ID ? "/#book" : `/repair/${encodeURIComponent(slug)}`;
}

/** The form's full address, as it goes in an email or is copied to share. */
export function publicRequestUrl(
  orgId: string,
  slug: string,
  env: Record<string, string | undefined> = process.env,
): string {
  return `${linkOriginForOrg(orgId, env) || DEV_ORIGIN}${publicRequestPath(orgId, slug)}`;
}

/** The printable counter poster with a QR code to the form. */
export function publicPosterUrl(
  orgId: string,
  slug: string,
  env: Record<string, string | undefined> = process.env,
): string {
  return `${linkOriginForOrg(orgId, env) || DEV_ORIGIN}/repair/${encodeURIComponent(slug)}/poster`;
}

export type PublicRequestForm = { url: string; posterUrl: string };

/** Whether a business takes requests through the form: active, repairs on, and in the repair trade. */
export function offersPublicRequestForm(org: { isActive: boolean; hasJobs: boolean; staged: boolean }): boolean {
  return org.isActive && org.hasJobs && !org.staged;
}

/**
 * The first phone number in the business's contact line, as WhatsApp's link
 * wants it (digits only), or null when there is none to use.
 */
export function whatsAppNumberFrom(contacts: string | null | undefined): string | null {
  for (const part of (contacts ?? "").split(/[,/|;\n]/)) {
    const number = dialledPhone(part);
    if (number) return number.replace(/\D/g, "");
  }
  return null;
}

async function offersForm(org: { id: string; isActive: boolean }): Promise<boolean> {
  if (!org.isActive) return false;
  const [modules, trade] = await Promise.all([getOrgModules(org.id), loadOrgTrade(org.id)]);
  return offersPublicRequestForm({ isActive: org.isActive, hasJobs: modules.has(OrgModule.JOBS), staged: trade.stages !== null });
}

/** The business's form and poster addresses, or null when it has no form. */
export async function publicRequestFormFor(orgId: string): Promise<PublicRequestForm | null> {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, slug: true, isActive: true } });
  if (!org || !(await offersForm(org))) return null;
  return { url: publicRequestUrl(org.id, org.slug), posterUrl: publicPosterUrl(org.id, org.slug) };
}

/** The business behind a form address, or null when that address has no form. */
export async function businessForPublicForm(slug: string) {
  const org = await prisma.organization.findUnique({
    where: { slug },
    select: { id: true, slug: true, name: true, isActive: true },
  });
  if (!org || !(await offersForm(org))) return null;
  return org;
}

/**
 * Who is emailed when a request comes in for a business other than Eagle: its
 * active administrators, unless they switched repair request alerts off in
 * Settings > Notifications. Eagle's alerts go to its own inbox instead.
 */
export async function requestAlertRecipients(orgId: string): Promise<string[]> {
  if (orgId === EIS_ORG_ID) return [];
  const admins = await prisma.user.findMany({
    where: { orgId, role: "ADMIN", isActive: true },
    select: { email: true, notificationPreferences: true },
    orderBy: { createdAt: "asc" },
    take: 10,
  });
  return admins
    .filter((u) => (u.notificationPreferences as Record<string, unknown> | null)?.notifyRepairRequest !== false)
    .map((u) => u.email.trim())
    .filter(Boolean);
}
