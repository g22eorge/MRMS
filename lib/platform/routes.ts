import type { BadgeTone } from "@/components/ui/StatusBadge";

export const PLATFORM_ROUTES = {
  home: "/platform",
  payments: "/platform/payments",
  announcements: "/platform/announcements",
  audit: "/platform/audit",
  errors: "/platform/errors",
  settings: "/platform/settings",
  /** A business's page, on one of its parts. */
  org: (orgId: string, tab?: PlatformOrgTab) =>
    `/platform/orgs/${orgId}${tab && tab !== "overview" ? `?tab=${tab}` : ""}`,
} as const;

export const PLATFORM_ORG_TABS = [
  { key: "overview", label: "Overview" },
  { key: "billing", label: "Billing" },
  { key: "modules", label: "Modules" },
  { key: "users", label: "Users" },
  { key: "settings", label: "Settings" },
] as const;
export type PlatformOrgTab = (typeof PLATFORM_ORG_TABS)[number]["key"];

export function platformOrgTab(value: string | undefined): PlatformOrgTab {
  return PLATFORM_ORG_TABS.find((tab) => tab.key === value)?.key ?? "overview";
}

/** What a subscription status is called on the console. */
export const PLATFORM_STATUS_LABEL: Record<string, string> = {
  TRIALING: "On trial",
  ACTIVE: "Active",
  PAST_DUE: "Payment overdue",
  CANCELLED: "Cancelled",
};

export const PLATFORM_ADMIN_PERMISSION = "platform_admin";

/** StatusBadge tones for plan / billing-status pills (DataTable pages). */
export const PLATFORM_PLAN_TONE: Record<string, BadgeTone> = {
  STARTER: "neutral",
  STANDARD: "sky",
  GROWTH: "warning",
  PREMIUM: "violet",
  ENTERPRISE: "purple",
};

export const PLATFORM_STATUS_TONE: Record<string, BadgeTone> = {
  TRIALING: "info",
  ACTIVE: "success",
  PAST_DUE: "danger",
  CANCELLED: "neutral",
};
