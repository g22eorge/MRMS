/**
 * Two-step sign-in is required for the accounts that can move money or change
 * who sees what: owners and administrators, managers, and finance.
 *
 * It is phased in. Until TWO_STEP_REQUIRED_FROM (default 15 January 2027,
 * Kampala time) those accounts see a notice asking them to turn it on; from
 * that moment their pages open only after they have, and Settings -> Profile,
 * where it is turned on, stays open to them. TWO_STEP_REQUIRED_FROM=off keeps
 * it optional for everyone. Platform console accounts already need it
 * (lib/auth.ts).
 */

export const ROLES_NEEDING_TWO_STEP = new Set(["ADMIN", "MANAGER", "FINANCE"]);

const DEFAULT_FROM = "2027-01-15T00:00:00+03:00";

/** Where an account that must turn it on is sent, and the pages it may still open. */
export const TWO_STEP_SETUP_PAGE = "/settings/profile";

export function twoStepRequiredFrom(env: NodeJS.ProcessEnv = process.env): Date | null {
  const raw = env.TWO_STEP_REQUIRED_FROM?.trim();
  if (raw === "off") return null;
  const at = new Date(raw || DEFAULT_FROM);
  return Number.isNaN(at.getTime()) ? new Date(DEFAULT_FROM) : at;
}

export type TwoStepStatus = "ok" | "due" | "required";

/** "due": show the notice; "required": send the account to turn it on. Pure. */
export function twoStepStatus(
  input: { role: string | null | undefined; twoFactorEnabled: boolean | null | undefined },
  now: Date = new Date(),
  from: Date | null = twoStepRequiredFrom(),
): TwoStepStatus {
  if (input.twoFactorEnabled || !from || !input.role || !ROLES_NEEDING_TWO_STEP.has(input.role)) return "ok";
  return now.getTime() >= from.getTime() ? "required" : "due";
}

/** True for the setup page and anything under it, so the redirect never loops. */
export function isTwoStepSetupPage(askedPage: string | null | undefined): boolean {
  if (!askedPage) return false;
  const path = askedPage.split("?")[0] ?? "";
  return path === TWO_STEP_SETUP_PAGE || path.startsWith(`${TWO_STEP_SETUP_PAGE}/`);
}
