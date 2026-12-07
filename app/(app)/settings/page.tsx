import { redirect } from "next/navigation";

import { requireOrgSession } from "@/lib/org-context";
import { businessSettingsHome } from "@/lib/nav/settings-home";

/**
 * /settings opens where the top-bar gear goes: the business settings this
 * person may change, or their own profile when there are none.
 */
export default async function SettingsIndexPage() {
  const { user } = await requireOrgSession();
  redirect(businessSettingsHome(user) ?? "/settings/profile");
}
