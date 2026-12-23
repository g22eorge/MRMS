import { can, type PermissionUser } from "@/lib/permissions";

/**
 * Items on their way to a form in the browser, with the cost taken out for a
 * person who may not see it (ADR-016). Hiding it on the screen is not enough.
 */
export function costsFor(user: PermissionUser) {
  const seesCosts = can.viewCosts(user);
  return <T extends { unitCost: number | null }>(parts: T[]): T[] =>
    seesCosts ? parts : parts.map((part) => ({ ...part, unitCost: null }));
}
