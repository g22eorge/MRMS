import type { Role } from "@prisma/client";

import { can } from "@/lib/permissions";

/**
 * Where the top-bar gear leads: the first section of Settings about the
 * business that this person may use, in the order the Settings menu lists
 * them (app/(app)/settings/layout.tsx). Null when they have none, so the gear
 * is not shown: their own profile is reached from the profile menu instead.
 */
export function businessSettingsHome(user: { role: Role | string; permissions?: string[] }): string | null {
  if (user.role === "ADMIN") return "/settings/users";
  if (user.role === "OPS") return "/settings/notifications/templates";
  if (can.viewBilling({ role: user.role as Role, permissions: user.permissions })) return "/settings/billing";
  return null;
}
