/**
 * Who in a customer company may approve work through the portal (owner,
 * 2026-12-20). Accepting a quotation commits the company to pay, and a portal
 * login's role was only a label: a MEMBER could approve too. The company's
 * admin and its IT officer (the role new logins get) may approve; a member
 * can see the repair and write to the shop, and is told who can approve.
 */
const APPROVER_ROLES = new Set(["ORG_ADMIN", "IT_OFFICER"]);

export function portalUserMayApprove(role: string | null | undefined): boolean {
  return APPROVER_ROLES.has(String(role ?? "").toUpperCase());
}

export const PORTAL_APPROVER_NOTE = "Only your company's admin or IT officer can approve. Ask them to approve it, or ask the shop to change your access.";
