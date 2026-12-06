// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { formatEATDateTime } from "@/lib/date-eat";
import { hashPassword } from "better-auth/crypto";
import { Role } from "@prisma/client";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { UserAccessControlPanel } from "@/components/settings/UserAccessControlPanel";
import { UserDetailsForm } from "@/components/settings/UserDetailsForm";
import { UserPasswordResetForm } from "@/components/settings/UserPasswordResetForm";
import { EXTRA_PERMISSIONS } from "@/lib/permissions";
import { isPlatformAdminEmail } from "@/lib/platform-admin";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { inviteSchema, INVITE_TTL_DAYS, type InviteState } from "@/lib/invites";
import { InvitePanel } from "@/components/settings/InvitePanel";
import { Disclosure, DisclosureButton, DisclosurePanel } from "@/components/shared/Disclosure";
import { RowActionsMenu, MenuActionButton, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { checkUserLimit, claimSeat, planIncludes } from "@/lib/plan-limits";
import { assertOrgCanMutate } from "@/lib/org-write";
import { rateLimit } from "@/lib/rate-limit";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { flash } from "@/lib/flash";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { describeOpenWork, handOverOpenWork, openWork, openWorkTotal } from "@/lib/users/handover";
import { historyMessage, userHistory, accessChangesKept } from "@/lib/users/user-history";
type SearchParams = {
  q?: string;
  userId?: string;
  limitError?: string;
  tab?: string;
  /** "archived" lists deactivated accounts; anything else lists active ones. */
  view?: string;
  /** "1" while the archive step is asking who takes over open work. */
  handover?: string;
};

type UserDetailsState = {
  error?: string;
  success?: string;
};

type UserPasswordResetState = {
  error?: string;
  success?: string;
};

const createUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: z.string().optional(),
  password: z.string().min(8),
  role: z.nativeEnum(Role),
});

const updateUserDetailsSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2).max(80),
  email: z.string().email(),
  phone: z.string().optional(),
});

const resetPasswordSchema = z.object({
  userId: z.string().min(1),
  password: z.string().min(8),
  confirm: z.string().min(8),
}).refine((data) => data.password === data.confirm, {
  message: "Passwords do not match",
  path: ["confirm"],
});

type PermissionOption = {
  key: string;
  group: string;
  action: string;
  label: string;
  description: string;
  permission?: (typeof EXTRA_PERMISSIONS)[number];
  mutable: boolean;
};

const roleOptions: Array<{ value: Role; label: string; description: string }> = [
  { value: Role.ADMIN, label: "Admin", description: "Everything, including users and financial approvals." },
  { value: Role.MANAGER, label: "Manager", description: "Operations, staff workload and pipeline." },
  { value: Role.TECH_MANAGER, label: "Tech Manager", description: "Technician performance, turnaround and workload." },
  { value: Role.FINANCE, label: "Finance", description: "Invoices, cost approvals, settlements and reports." },
  { value: Role.SALES, label: "Sales", description: "Intake, client approvals, quotes and sales." },
  { value: Role.SALES_MANAGER, label: "Sales Manager", description: "Manages sales team, quotations, targets, and commissions." },
  { value: Role.SALES_CORPORATE, label: "Corporate Sales", description: "Handles corporate accounts, invoices, and bulk quotations." },
  { value: Role.SALES_RETAIL, label: "Retail Sales", description: "Handles walk-in retail sales, quotations, and handovers." },
  { value: Role.SALES_POS, label: "POS Operator", description: "Runs point-of-sale transactions and daily cashier sessions." },
  { value: Role.OPS, label: "Operations/Accounts", description: "Coordinates workflow, billing, settlement, and daily operations." },
  { value: Role.OPERATIONS_MANAGER, label: "Operations Manager", description: "Jobs, sales, finance, inventory and staff, without admin rights." },
  { value: Role.FRONT_DESK, label: "Front Desk", description: "Handles front desk intake, customer details, and handover documents." },
  { value: Role.TECH_FIELD, label: "Field Technician", description: "Site visits, collections, deliveries and sign-offs." },
  { value: Role.TECHNICIAN_INTERNAL, label: "Internal Technician", description: "Works diagnosis and in-house repair execution." },
  { value: Role.TECHNICIAN_EXTERNAL, label: "External Technician", description: "External workflow access without client identity or billing history." },
];

const roleDefaults: Record<Role, Array<(typeof EXTRA_PERMISSIONS)[number]>> = {
  ADMIN: [
    "can_run_internal_repairs",
    "can_intake",
    "can_manage_intake",
    "can_search_jobs",
    "can_generate_job_cards",
    "can_view_job_progress",
    "can_view_approved_cost",
    "can_assign_jobs",
    "can_view_external_updates",
    "can_view_external_quotes",
    "can_review_external_bills",
    "can_view_accounts_summary",
    "can_approve_invoices",
  ],
  MANAGER: [
    "can_manage_intake",
    "can_search_jobs",
    "can_generate_job_cards",
    "can_assign_jobs",
    "can_view_approved_cost",
    "can_view_external_updates",
    "can_view_external_quotes",
    "can_review_external_bills",
    "can_view_accounts_summary",
    "can_approve_invoices",
  ],
  TECH_MANAGER: [
    "can_run_internal_repairs",
    "can_manage_intake",
    "can_search_jobs",
    "can_generate_job_cards",
    "can_assign_jobs",
    "can_view_job_progress",
    "can_view_approved_cost",
    "can_view_external_updates",
    "can_view_external_quotes",
    "can_review_external_bills",
  ],
  FINANCE: [
    "can_search_jobs",
    "can_view_approved_cost",
    "can_view_external_quotes",
    "can_review_external_bills",
    "can_view_accounts_summary",
    "can_approve_invoices",
  ],
  SALES: [
    "can_intake",
    "can_manage_intake",
    "can_search_jobs",
    "can_generate_job_cards",
    "can_view_job_progress",
    "can_view_approved_cost",
    "can_view_external_quotes",
  ],
  SALES_MANAGER: [
    "can_search_jobs",
    "can_view_job_progress",
    "can_view_approved_cost",
    "can_view_accounts_summary",
    "can_approve_invoices",
    "can_create_leads",
    "can_view_all_sales",
    "can_create_quotations",
    "can_approve_quotations",
    "can_override_discount",
    "can_create_invoices",
    "can_manage_commissions",
    "can_set_targets",
    "can_view_team_targets",
  ],
  SALES_CORPORATE: [
    "can_search_jobs",
    "can_create_leads",
    "can_create_quotations",
    "can_create_invoices",
  ],
  SALES_RETAIL: [
    "can_search_jobs",
    "can_create_leads",
    "can_create_quotations",
    "can_open_pos_session",
  ],
  SALES_POS: [
    "can_open_pos_session",
  ],
  OPS: [
    "can_manage_intake",
    "can_search_jobs",
    "can_generate_job_cards",
    "can_assign_jobs",
    "can_view_external_updates",
    "can_view_external_quotes",
    "can_review_external_bills",
    "can_view_accounts_summary",
    "can_approve_invoices",
  ],
  OPERATIONS_MANAGER: [
    "can_manage_intake",
    "can_search_jobs",
    "can_generate_job_cards",
    "can_assign_jobs",
    "can_view_external_updates",
    "can_view_external_quotes",
    "can_review_external_bills",
    "can_view_accounts_summary",
    "can_approve_invoices",
    "can_run_financial_reports",
    "can_create_quotations",
    "can_approve_quotations",
    "can_create_invoices",
    "can_open_pos_session",
    "can_process_refunds",
    "can_manage_inventory",
  ],
  FRONT_DESK: [
    "can_intake",
    "can_manage_intake",
    "can_generate_job_cards",
    "can_view_job_progress",
    "can_search_jobs",
  ],
  // Legacy alias.
  INTAKE: [
    "can_intake",
    "can_manage_intake",
    "can_generate_job_cards",
    "can_view_job_progress",
    "can_search_jobs",
  ],
  TECHNICIAN_INTERNAL: [
    "can_run_internal_repairs",
    "can_search_jobs",
    "can_view_job_progress",
    "can_view_external_updates",
  ],
  TECH_FIELD: [
    "can_search_jobs",
    "can_view_job_progress",
    "can_manage_field_visits",
    "can_record_field_signoffs",
  ],
  TECHNICIAN_EXTERNAL: [],
};

const roleCapabilities: Record<Role, string[]> = {
  ADMIN: [
    "dashboard_view",
    "jobs_view",
    "jobs_assign",
    "jobs_create",
    "intake_manage",
    "device_records",
    "client_records",
    "tech_notes",
    "parts_bills",
    "invoices_view",
    "invoices_approve",
    "reports_export",
    "users_manage",
    "settings_admin",
    "approval_cost",
    "delete_records",
    "download_docs",
  ],
  MANAGER: [
    "dashboard_view",
    "jobs_view",
    "jobs_assign",
    "jobs_create",
    "intake_manage",
    "device_records",
    "client_records",
    "parts_bills",
    "invoices_view",
    "invoices_approve",
    "reports_export",
    "approval_cost",
    "download_docs",
  ],
  TECH_MANAGER: [
    "dashboard_view",
    "jobs_view",
    "jobs_assign",
    "jobs_create",
    "intake_manage",
    "device_records",
    "client_records",
    "tech_notes",
    "parts_bills",
    "approval_cost",
    "download_docs",
  ],
  FINANCE: [
    "dashboard_view",
    "jobs_view",
    "client_records",
    "parts_bills",
    "invoices_view",
    "invoices_approve",
    "reports_export",
    "approval_cost",
    "download_docs",
  ],
  SALES: [
    "dashboard_view",
    "jobs_view",
    "jobs_create",
    "intake_manage",
    "device_records",
    "client_records",
    "invoices_view",
    "reports_export",
    "approval_cost",
    "download_docs",
  ],
  SALES_MANAGER: [
    "dashboard_view",
    "jobs_view",
    "jobs_create",
    "client_records",
    "invoices_view",
    "invoices_approve",
    "reports_export",
    "approval_cost",
    "download_docs",
  ],
  SALES_CORPORATE: [
    "dashboard_view",
    "jobs_view",
    "client_records",
    "invoices_view",
    "download_docs",
  ],
  SALES_RETAIL: [
    "dashboard_view",
    "jobs_view",
    "client_records",
    "download_docs",
  ],
  SALES_POS: [
    "dashboard_view",
    "jobs_view",
  ],
  OPS: [
    "dashboard_view",
    "jobs_view",
    "jobs_assign",
    "jobs_create",
    "intake_manage",
    "device_records",
    "client_records",
    "tech_notes",
    "parts_bills",
    "invoices_view",
    "invoices_approve",
    "reports_export",
    "approval_cost",
    "download_docs",
  ],
  OPERATIONS_MANAGER: [
    "dashboard_view",
    "jobs_view",
    "jobs_assign",
    "jobs_create",
    "intake_manage",
    "device_records",
    "client_records",
    "tech_notes",
    "parts_bills",
    "invoices_view",
    "invoices_approve",
    "reports_export",
    "approval_cost",
    "download_docs",
  ],
  FRONT_DESK: [
    "dashboard_view",
    "jobs_view",
    "jobs_create",
    "intake_manage",
    "device_records",
    "client_records",
    "download_docs",
  ],
  // Legacy alias.
  INTAKE: [
    "dashboard_view",
    "jobs_view",
    "jobs_create",
    "intake_manage",
    "device_records",
    "client_records",
    "download_docs",
  ],
  TECHNICIAN_INTERNAL: [
    "dashboard_view",
    "jobs_view",
    "device_records",
    "tech_notes",
    "download_docs",
  ],
  TECH_FIELD: [
    "dashboard_view",
    "jobs_view",
    "device_records",
    "tech_notes",
  ],
  TECHNICIAN_EXTERNAL: [
    "dashboard_view",
    "jobs_view",
    "tech_notes",
  ],
};

const permissionOptions: PermissionOption[] = [
  { key: "dashboard_view", group: "Dashboard Access", action: "View", label: "Dashboard overview", description: "Access the operational dashboard and queue counters.", mutable: false },
  { key: "jobs_view", group: "Job Management", action: "View", label: "View jobs", description: "Open job queues and job detail screens.", permission: "can_search_jobs", mutable: true },
  { key: "jobs_assign", group: "Job Management", action: "Assign", label: "Assign jobs", description: "Assign jobs to internal or external technicians.", permission: "can_assign_jobs", mutable: true },
  { key: "jobs_create", group: "Job Management", action: "Create", label: "Create jobs", description: "Create intake jobs and convert requests into active jobs.", permission: "can_intake", mutable: true },
  { key: "intake_manage", group: "Intake Process", action: "Edit", label: "Manage intake", description: "Update intake funnel and intake stage ownership.", permission: "can_manage_intake", mutable: true },
  { key: "device_records", group: "Device Records", action: "Edit", label: "Update device records", description: "Edit serial, accessories, and condition records.", permission: "can_view_job_progress", mutable: true },
  { key: "client_records", group: "Client Records", action: "View", label: "View client records", description: "Access client profile and contact details.", mutable: false },
  { key: "tech_notes", group: "Technician Updates", action: "Edit", label: "Technician updates", description: "Add diagnosis, repair notes, and update progress.", permission: "can_run_internal_repairs", mutable: true },
  { key: "parts_bills", group: "Parts and Bills", action: "View", label: "Review parts and external bills", description: "Review billables tied to parts and external costs.", permission: "can_review_external_bills", mutable: true },
  { key: "invoices_view", group: "Invoices and Payments", action: "View", label: "View invoice and settlement", description: "Open invoice workspace and settlement records.", permission: "can_view_accounts_summary", mutable: true },
  { key: "invoices_approve", group: "Invoices and Payments", action: "Approve", label: "Approve invoices", description: "Approve invoice-sensitive actions and finance approvals.", permission: "can_approve_invoices", mutable: true },
  { key: "reports_export", group: "Reports", action: "Export", label: "Export reports", description: "View and export operational and finance reports.", permission: "can_view_accounts_summary", mutable: true },
  { key: "users_manage", group: "User Management", action: "Edit", label: "Manage users", description: "Create, update, deactivate, and assign user access.", mutable: false },
  { key: "settings_admin", group: "Settings", action: "Edit", label: "Admin settings", description: "Manage branding and system-level settings.", mutable: false },
  { key: "approval_cost", group: "Approvals", action: "Approve", label: "Approve quoted cost", description: "Approve and publish final approved costs.", permission: "can_view_approved_cost", mutable: true },
  { key: "delete_records", group: "Delete/Edit Restrictions", action: "Delete", label: "Delete records", description: "Delete/archive sensitive records when policy allows.", mutable: false },
  { key: "download_docs", group: "Delete/Edit Restrictions", action: "Download", label: "Download documents", description: "Download handover, quotation, and invoice PDFs.", permission: "can_generate_job_cards", mutable: true },
];

function roleLabel(role: Role) {
  if (role === "TECHNICIAN_INTERNAL") return "Internal Technician";
  if (role === "TECHNICIAN_EXTERNAL") return "External Technician";
  if (role === "FRONT_DESK" || role === "INTAKE") return "Front Desk";
  if (role === "OPS") return "Operations/Accounts";
  if (role === "MANAGER") return "Manager";
  if (role === "TECH_MANAGER") return "Tech Manager";
  if (role === "FINANCE") return "Finance";
  if (role === "SALES") return "Sales";
  const found = roleOptions.find((r) => r.value === role);
  if (found) return found.label;
  return "Admin";
}

function formatDateTime(value?: Date | null) {
  if (!value) return "No activity yet";
  return formatEATDateTime(value);
}

function allowedExtraPermissionsForRole(role: Role, values: Array<(typeof EXTRA_PERMISSIONS)[number]>) {
  if (role === "TECHNICIAN_EXTERNAL") return [];
  return Array.from(new Set(values));
}

function searchMatches(user: {
  name: string;
  email: string;
  phone: string | null;
  role: Role;
}, query: string) {
  if (!query) return true;
  const haystack = [
    user.name,
    user.email,
    user.phone ?? "",
    user.role,
    roleLabel(user.role),
  ].join(" ").toLowerCase();
  return haystack.includes(query.toLowerCase());
}

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, orgId } = await requireOrgSession();
  if (user.role !== "ADMIN") {
    redirect("/dashboard");
  }

  async function updateUserDetails(state: UserDetailsState, formData: FormData): Promise<UserDetailsState> {
    "use server";

    const { session, user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    if (actor.role !== "ADMIN") return { error: "Not authorized" };
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });

    const parsed = updateUserDetailsSchema.safeParse({
      id: String(formData.get("id") ?? "").trim(),
      name: String(formData.get("name") ?? "").trim(),
      email: String(formData.get("email") ?? "").trim().toLowerCase(),
      phone: String(formData.get("phone") ?? "").trim(),
    });

    if (!parsed.success) return { error: "Invalid user details" };

    const existing = await prisma.user.findFirst({
      where: { id: parsed.data.id, orgId: actorOrgId },
      select: { id: true, name: true, email: true, phone: true },
    });
    if (!existing) return { error: "User not found" };

    const emailConflict = await prisma.user.findFirst({
      where: { email: parsed.data.email, NOT: { id: parsed.data.id } },
      select: { id: true },
    });
    if (emailConflict) return { error: "Email is already in use by another user" };

    // Platform-admin identity is decided by email alone (lib/platform-admin.ts),
    // so letting a tenant admin type that address here would hand them the
    // platform console. The unique index blocks
    // it only while that account actually exists.
    if (isPlatformAdminEmail(parsed.data.email) && !isPlatformAdminEmail(existing.email)) {
      return { error: "That email address is reserved." };
    }

    const nextPhone = parsed.data.phone ? parsed.data.phone : null;
    const changed = {
      name: existing.name !== parsed.data.name,
      email: existing.email !== parsed.data.email,
      phone: (existing.phone ?? null) !== nextPhone,
    };

    if (!changed.name && !changed.email && !changed.phone) {
      return { success: "No changes to save" };
    }

    await prisma.user.update({
      where: { id: parsed.data.id },
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        phone: nextPhone,
      },
    });

    try {
      await prisma.userAccessAudit.create({
        data: {
          actorUserId: session.user.id,
          targetUserId: parsed.data.id,
          action: "USER_DETAILS_UPDATED",
          detail: JSON.stringify({
            from: { name: existing.name, email: existing.email, phone: existing.phone ?? null },
            to: { name: parsed.data.name, email: parsed.data.email, phone: nextPhone },
          }),
        },
      });
    } catch {
      // ignore if audit table isn't migrated yet
    }

    revalidatePath("/settings/users");
    return { success: "User details saved" };
  }

  /**
   * Switch two-step sign-in off for a colleague who has lost their phone and
   * their backup codes. They sign in with their password alone afterwards and
   * can set it up again themselves. Signs them out everywhere, so a session
   * someone else may be holding ends too.
   */
  async function resetUserTwoFactor(formData: FormData) {
    "use server";

    const { user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    if (actor.role !== "ADMIN") return;
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const targetId = String(formData.get("userId") ?? "").trim();
    const target = await prisma.user.findFirst({ where: { id: targetId, orgId: actorOrgId }, select: { id: true, email: true } });
    if (!target) return;
    // The platform console account is recovered by the platform, not a tenant,
    // and that includes its owner resetting it from here without the current
    // password (owner decision, 2026-12-03).
    if (isPlatformAdminEmail(target.email)) {
      redirect(flash(`/settings/users?${new URLSearchParams({ userId: target.id, tab: "security" }).toString()}`, "That account cannot be reset here.", "failed"));
    }

    await prisma.$transaction([
      prisma.twoFactor.deleteMany({ where: { userId: target.id } }),
      prisma.user.update({ where: { id: target.id }, data: { twoFactorEnabled: false } }),
      prisma.session.deleteMany({ where: { userId: target.id } }),
    ]);
    await writeSystemAuditEvent({
      orgId: actorOrgId,
      actorUserId: actor.id,
      entityType: "User",
      entityId: target.id,
      action: "USER_TWO_FACTOR_RESET",
      summary: `Two-step sign-in switched off for ${target.email} by an administrator`,
    });
    redirect(flash(`/settings/users?${new URLSearchParams({ userId: target.id, tab: "security" }).toString()}`, "Two-step sign-in switched off"));
  }

  async function resetUserPassword(state: UserPasswordResetState, formData: FormData): Promise<UserPasswordResetState> {
    "use server";

    const { session, user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    if (actor.role !== "ADMIN") return { error: "Not authorized" };
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });

    const parsed = resetPasswordSchema.safeParse({
      userId: String(formData.get("userId") ?? "").trim(),
      password: String(formData.get("password") ?? ""),
      confirm: String(formData.get("confirm") ?? ""),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Invalid password" };
    }

    const target = await prisma.user.findFirst({ where: { id: parsed.data.userId, orgId: actorOrgId }, select: { id: true, email: true } });
    if (!target) return { error: "User not found" };
    // The platform console account is recovered by the platform, not a tenant,
    // and that includes its owner resetting it from here without the current
    // password (owner decision, 2026-12-03).
    if (isPlatformAdminEmail(target.email)) {
      return { error: "That account cannot be reset here." };
    }

    const hashed = await hashPassword(parsed.data.password);

    await prisma.$transaction(async (tx) => {
      const updated = await tx.account.updateMany({
        where: { userId: parsed.data.userId, providerId: "credential" },
        data: { password: hashed },
      });
      if (updated.count === 0) {
        await tx.account.create({
          data: {
            accountId: parsed.data.userId,
            providerId: "credential",
            userId: parsed.data.userId,
            password: hashed,
          },
        });
      }

      // Force re-login everywhere after reset.
      await tx.session.deleteMany({ where: { userId: parsed.data.userId } });

      // The admin typed this password, so the admin knows it: the user picks
      // their own at the next sign-in. Not when an admin resets their own.
      await tx.user.update({
        where: { id: parsed.data.userId },
        data: { mustChangePassword: parsed.data.userId !== session.user.id },
      });
    });

    try {
      await prisma.userAccessAudit.create({
        data: {
          actorUserId: session.user.id,
          targetUserId: parsed.data.userId,
          action: "PASSWORD_RESET",
          detail: JSON.stringify({ method: "ADMIN_RESET", signedOutAllSessions: true }),
        },
      });
    } catch {
      // ignore
    }

    revalidatePath("/settings/users");
    return { success: "Password reset. User has been signed out." };
  }

  async function saveAccessChanges(formData: FormData) {
    "use server";

    const { session, user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    if (actor.role !== "ADMIN") return;
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });

    const targetUserId = String(formData.get("userId") ?? "").trim();
    const q = String(formData.get("q") ?? "").trim();
    const nextRole = String(formData.get("role") ?? "") as Role;
    const submittedPermissionValues = formData
      .getAll("permissions")
      .map((value) => String(value).trim())
      .filter((value): value is (typeof EXTRA_PERMISSIONS)[number] =>
        EXTRA_PERMISSIONS.includes(value as (typeof EXTRA_PERMISSIONS)[number]),
      );

    if (!targetUserId || !Object.values(Role).includes(nextRole)) {
      redirect(`/settings/users?${new URLSearchParams({ q, userId: targetUserId }).toString()}`);
    }

    const permissionValues = allowedExtraPermissionsForRole(nextRole, submittedPermissionValues);

    const target = await prisma.user.findFirst({
      where: { id: targetUserId, orgId: actorOrgId },
      select: {
        id: true,
        role: true,
      },
    });
    if (!target) {
      redirect(`/settings/users${q ? `?${new URLSearchParams({ q }).toString()}` : ""}`);
    }

    if (target.id === session.user.id && nextRole !== "ADMIN") {
      redirect(`/settings/users?${new URLSearchParams({ q, userId: targetUserId }).toString()}`);
    }

    let currentPermissionValues: string[] = [];
    try {
      const rows = await prisma.$queryRaw<Array<{ permission: string }>>`
        SELECT "permission" FROM "UserPermission" WHERE "userId" = ${targetUserId}
      `;
      currentPermissionValues = rows.map((row) => row.permission).filter(Boolean);
    } catch {
      currentPermissionValues = [];
    }

    const currentPermissions = new Set<string>(currentPermissionValues);
    const nextPermissions = new Set<string>(permissionValues);

    const added = [...nextPermissions].filter((permission) => !currentPermissions.has(permission));
    const removed = [...currentPermissions].filter((permission) => !nextPermissions.has(permission));
    const roleChanged = target.role !== nextRole;
    const permissionChanged = added.length > 0 || removed.length > 0;

    if (!roleChanged && !permissionChanged) {
      redirect(`/settings/users?${new URLSearchParams({ q, userId: targetUserId }).toString()}`);
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.updateMany({ where: { id: targetUserId, orgId: actorOrgId }, data: { role: nextRole } });
      await tx.userPermission.deleteMany({ where: { userId: targetUserId } });

      if (permissionValues.length > 0) {
        await tx.userPermission.createMany({
          data: permissionValues.map((permission) => ({ userId: targetUserId, permission })),
        });
      }
    });

    try {
      await prisma.userAccessAudit.create({
        data: {
          actorUserId: session.user.id,
          targetUserId,
          action: roleChanged ? "ROLE_AND_PERMISSION_UPDATED" : "PERMISSION_UPDATED",
          detail: JSON.stringify({
            fromRole: target.role,
            toRole: nextRole,
            added,
            removed,
          }),
        },
      });
    } catch {
      // Keep access updates successful even when audit table is not yet migrated.
    }

    await writeSystemAuditEvent({
      orgId: actorOrgId,
      actorUserId: session.user.id,
      entityType: "User",
      entityId: targetUserId,
      action: roleChanged ? "USER_ROLE_CHANGED" : "USER_PERMISSIONS_CHANGED",
      summary: roleChanged
        ? `Role ${target.role} → ${nextRole}${permissionChanged ? " (permissions updated)" : ""}`
        : `Permissions updated (+${added.length} / -${removed.length})`,
      before: { role: target.role, permissions: currentPermissionValues },
      after: { role: nextRole, permissions: permissionValues },
    });

    revalidatePath("/settings/users");
    redirect(flash(`/settings/users?${new URLSearchParams({ q, userId: targetUserId }).toString()}`, "Access changes saved"));
  }

  async function setUserAccessMode(formData: FormData) {
    "use server";
    const { session, user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    if (actor.role !== "ADMIN") return;
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const targetUserId = String(formData.get("userId") ?? "").trim();
    const accessMode = String(formData.get("accessMode") ?? "");
    if (!targetUserId || (accessMode !== "FULL" && accessMode !== "READ_ONLY")) return;
    // Never let an admin lock themselves out of write access.
    if (targetUserId === session.user.id && accessMode === "READ_ONLY") return;
    const existing = await prisma.user.findFirst({ where: { id: targetUserId, orgId: actorOrgId }, select: { id: true, accessMode: true } });
    if (!existing) return;
    const prev = (existing.accessMode as unknown as "FULL" | "READ_ONLY") ?? "FULL";
    if (prev === accessMode) return;
    await prisma.user.updateMany({ where: { id: targetUserId, orgId: actorOrgId }, data: { accessMode } });
    await prisma.userAccessAudit.create({
      data: { actorUserId: session.user.id, targetUserId, action: "ACCESS_MODE_UPDATED", detail: JSON.stringify({ from: prev, to: accessMode }) },
    }).catch(() => {});
    revalidatePath("/settings/users");
  }

  async function toggleUserActive(formData: FormData) {
    "use server";
    const { user: actor, orgId: actorOrgId, session, org } = await requireOrgSession();
    if (actor.role !== "ADMIN") return;
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const targetId = String(formData.get("userId") ?? "").trim();
    const q = String(formData.get("q") ?? "").trim();
    if (!targetId || targetId === session.user.id) return; // can't deactivate yourself
    const target = await prisma.user.findFirst({ where: { id: targetId, orgId: actorOrgId }, select: { id: true, isActive: true } });
    if (!target) return;
    const back = `/settings/users?${new URLSearchParams({ q, userId: targetId }).toString()}`;
    let handedOver = "";
    if (target.isActive) {
      // "" = not asked yet, "none" = leave the work where it is, else the colleague taking it.
      const handover = String(formData.get("handover") ?? "").trim();
      if (!handover && openWorkTotal(await openWork(prisma, actorOrgId, targetId)) > 0) {
        redirect(`${back}&handover=1`);
      }
      if (handover && handover !== "none") {
        const receiver = await prisma.user.findFirst({
          where: { id: handover, orgId: actorOrgId, isActive: true, role: { not: "TECHNICIAN_EXTERNAL" }, NOT: { id: targetId } },
          select: { id: true, name: true },
        });
        if (!receiver) redirect(flash(`${back}&handover=1`, "Choose an active staff member to take over.", "failed"));
        const moved = await prisma.$transaction(async (tx) => {
          const work = await handOverOpenWork(tx, { orgId: actorOrgId, fromId: targetId, toId: receiver.id, byId: session.user.id });
          await tx.user.update({ where: { id: targetId }, data: { isActive: false } });
          return work;
        });
        handedOver = `${describeOpenWork(moved)} handed to ${receiver.name}`;
      } else {
        await prisma.user.update({ where: { id: targetId }, data: { isActive: false } });
      }
    } else {
      // Coming back takes a seat, like a new user does.
      const seat = await prisma.$transaction(async (tx) => {
        const claimed = await claimSeat(tx, actorOrgId);
        if (claimed.allowed) await tx.user.update({ where: { id: targetId }, data: { isActive: true } });
        return claimed;
      });
      if (!seat.allowed) redirect(`/settings/users?limitError=${encodeURIComponent(seat.reason)}`);
    }
    // Revoke all active sessions when deactivating
    if (target.isActive) {
      await prisma.session.deleteMany({ where: { userId: targetId } }).catch(() => {});
    }
    await writeSystemAuditEvent({
      orgId: actorOrgId,
      actorUserId: session.user.id,
      entityType: "User",
      entityId: targetId,
      action: target.isActive ? "USER_DEACTIVATED" : "USER_REACTIVATED",
      summary: `User ${target.isActive ? "deactivated" : "reactivated"}${handedOver ? `; ${handedOver}` : ""}`,
      before: { isActive: target.isActive },
      after: { isActive: !target.isActive },
    });
    revalidatePath("/settings/users");
    redirect(flash(back, target.isActive ? (handedOver ? `Archived. ${handedOver}.` : "Archived") : "Saved"));
  }

  async function deleteUser(formData: FormData) {
    "use server";
    const { user: actor, orgId: actorOrgId, session, org } = await requireOrgSession();
    if (actor.role !== "ADMIN") return;
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const targetId = String(formData.get("userId") ?? "").trim();
    if (!targetId || targetId === session.user.id) return; // can't delete yourself
    const target = await prisma.user.findFirst({ where: { id: targetId, orgId: actorOrgId }, select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true } });
    if (!target) return;
    const back = `/settings/users?${new URLSearchParams({ userId: targetId }).toString()}`;
    if (isPlatformAdminEmail(target.email)) redirect(flash(back, "That account cannot be deleted here.", "failed"));

    // The access changes made to this account are removed with it, so they are
    // read first and kept in the deletion's own audit entry.
    const accessChanges = accessChangesKept(
      await prisma.userAccessAudit.findMany({
        where: { targetUserId: targetId },
        select: { action: true, detail: true, createdAt: true, actorUser: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
        take: 500,
      }),
    );

    // Only an account nothing else points at can go; see lib/users/user-history.
    let blocked: string[] = [];
    try {
      blocked = await prisma.$transaction(async (tx) => {
        const kinds = await userHistory(tx, targetId);
        if (kinds.length > 0) return kinds;
        await tx.notification.deleteMany({ where: { userId: targetId } });
        await tx.user.delete({ where: { id: targetId } });
        return [];
      });
    } catch {
      // A link the check does not know about refused the delete. Nothing was removed.
      blocked = ["other records"];
    }
    if (blocked.length > 0) redirect(flash(back, historyMessage(target.name, blocked), "failed"));

    await writeSystemAuditEvent({
      orgId: actorOrgId,
      actorUserId: session.user.id,
      entityType: "User",
      entityId: targetId,
      action: "USER_DELETED",
      summary: `User ${target.name} deleted (no history)`,
      before: { name: target.name, email: target.email, role: target.role, isActive: target.isActive, createdAt: target.createdAt.toISOString(), accessChanges },
      after: null,
    });
    revalidatePath("/settings/users");
    redirect(flash("/settings/users", `${target.name} deleted`));
  }

  async function inviteUser(_prev: InviteState, formData: FormData): Promise<InviteState> {
    "use server";

    const { user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    if (actor.role !== "ADMIN") return { error: "Only admins can invite users." };
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });

    if (!(await planIncludes(actorOrgId, "inviteLinks"))) {
      return { error: "Invite links are not part of your plan. Create the user here instead, or upgrade your plan." };
    }

    const rl = await rateLimit.invite(actorOrgId);
    if (!rl.allowed) return { error: "Too many invites sent recently. Please wait before generating more." };

    const parsed = inviteSchema.safeParse({
      email: String(formData.get("email") ?? "").trim().toLowerCase(),
      role: String(formData.get("role") ?? "OPS"),
    });
    if (!parsed.success) return { fieldErrors: parsed.error.flatten().fieldErrors };

    const { email, role } = parsed.data;

    // Reserved, as on the create and edit paths: whoever opened the invite
    // link would hold an account at a platform admin's address.
    if (isPlatformAdminEmail(email)) return { error: "That email address is reserved." };

    // Block if email already belongs to this org.
    const existing = await prisma.user.findFirst({
      where: { email, orgId: actorOrgId },
      select: { id: true },
    });
    if (existing) return { error: "That email already has an account in this workspace." };

    // Enforce plan user limit.
    const userLimit = await checkUserLimit(actorOrgId);
    if (!userLimit.allowed) return { error: userLimit.reason };

    // Expire any previous pending invites for this email in this org.
    await prisma.userInvite.updateMany({
      where: { email, orgId: actorOrgId, usedAt: null },
      data: { expiresAt: new Date() },
    });

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + INVITE_TTL_DAYS);

    // The schema default is cuid(), which is mostly a timestamp plus a counter
    // and carries only ~41 bits of randomness. This token is a bearer credential:
    // redeeming it creates a fully provisioned staff account with the invited
    // role and no proof of email ownership, and /invite is public and not rate
    // limited. Generate it from a CSPRNG instead, like the portal session token.
    const inviteToken = randomBytes(32).toString("hex");

    const invite = await prisma.userInvite.create({
      data: { token: inviteToken, email, role, orgId: actorOrgId, invitedById: actor.id, expiresAt },
    });

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
    const inviteUrl = `${baseUrl}/invite/${invite.token}`;

    return { inviteUrl };
  }

  async function createUser(formData: FormData) {
    "use server";

    const { user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    if (actor.role !== "ADMIN") return;
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });

    const parsed = createUserSchema.safeParse({
      name: String(formData.get("name") ?? "").trim(),
      email: String(formData.get("email") ?? "").trim().toLowerCase(),
      phone: String(formData.get("phone") ?? "").trim(),
      password: String(formData.get("password") ?? ""),
      role: String(formData.get("role") ?? "OPS"),
    });

    if (!parsed.success) {
      redirect(`/settings/users?limitError=${encodeURIComponent("Check the name, email and password (at least 8 characters) and try again.")}`);
    }

    // Same reservation as the edit path: a new ADMIN carrying the platform
    // admin's address would inherit platform-wide access.
    if (isPlatformAdminEmail(parsed.data.email)) {
      redirect(`/settings/users?limitError=${encodeURIComponent("That email address is reserved.")}`);
    }

    const hashed = await hashPassword(parsed.data.password);
    // One transaction: the seat, the user and the sign-in record together, so
    // a failure half way leaves no user who can never sign in.
    const outcome = await prisma.$transaction(async (tx) => {
      const seat = await claimSeat(tx, actorOrgId);
      if (!seat.allowed) return { ok: false as const, reason: seat.reason };
      const user = await tx.user.create({
        data: {
          orgId: actorOrgId,
          name: parsed.data.name,
          email: parsed.data.email,
          phone: parsed.data.phone || null,
          role: parsed.data.role,
          emailVerified: true,
          // The admin typed this password, so the admin knows it: the user
          // picks their own at first sign-in.
          mustChangePassword: true,
        },
      });
      await tx.account.create({
        data: { accountId: user.id, providerId: "credential", userId: user.id, password: hashed },
      });
      return { ok: true as const, id: user.id };
    }).catch((error: unknown) => {
      if ((error as { code?: string }).code === "P2002") return { ok: false as const, reason: "A user with that email already exists." };
      throw error;
    });
    if (!outcome.ok) {
      redirect(`/settings/users?limitError=${encodeURIComponent(outcome.reason)}`);
    }
    const created = { id: outcome.id };

    await writeSystemAuditEvent({
      orgId: actorOrgId,
      actorUserId: actor.id,
      entityType: "User",
      entityId: created.id,
      action: "USER_CREATED",
      summary: `User created with role ${parsed.data.role}`,
    });

    revalidatePath("/settings/users");
    redirect(flash(`/settings/users?${new URLSearchParams({ userId: created.id }).toString()}`, "User created"));
  }


  const params = await searchParams;
  let q = "";
  // Deactivated accounts live in their own list. They used to sit at the
  // bottom of the one list with an "Off" badge, which is fine for one and
  // buries the working staff once a business has had some turnover.
  let view: "active" | "archived" = "active";
  let activeCount = 0;
  let archivedCount = 0;
  let filteredUsers: Array<{
    id: string;
    name: string;
    email: string;
    phone: string | null;
    role: Role;
    accessMode: string;
    isActive: boolean;
    twoFactorEnabled: boolean | null;
    createdAt: Date;
    updatedAt: Date;
    sessions: Array<{ updatedAt: Date }>;
    auditLogs: Array<{ createdAt: Date }>;
    permissionGrants: Array<{ permission: string }>;
  }> = [];
  let selectedUser: (typeof filteredUsers)[number] | null = null;
  let accessAudit: Array<{
    id: string;
    action: string;
    detail: string | null;
    createdAt: Date;
    actorUser: { name: string };
  }> = [];

  try {
    q = typeof params.q === "string" ? params.q.trim() : "";

    const users = await prisma.user.findMany({
      where: { orgId },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        accessMode: true,
        isActive: true,
        twoFactorEnabled: true,
        createdAt: true,
        updatedAt: true,
        sessions: {
          orderBy: { updatedAt: "desc" },
          take: 1,
          select: { updatedAt: true },
        },
        auditLogs: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { createdAt: true },
        },
      },
    });

    let permissionMap = new Map<string, string[]>();
    try {
      const rows = await prisma.$queryRaw<Array<{ userId: string; permission: string }>>`
        SELECT "userId", "permission" FROM "UserPermission"
      `;
      permissionMap = rows.reduce((acc, row) => {
        if (!acc.has(row.userId)) acc.set(row.userId, []);
        acc.get(row.userId)?.push(row.permission);
        return acc;
      }, new Map<string, string[]>());
    } catch {
      permissionMap = new Map();
    }

    const usersWithPermissions = users.map((entry) => ({
      ...entry,
      permissionGrants: (permissionMap.get(entry.id) ?? []).map((permission) => ({ permission })),
    }));

    activeCount = usersWithPermissions.filter((item) => item.isActive).length;
    archivedCount = usersWithPermissions.length - activeCount;
    // A link to a specific person opens the list they are in. Deactivating
    // someone redirects back with their id, and they have just left the active
    // list; without this the page would silently show somebody else.
    const requested = usersWithPermissions.find((item) => item.id === params.userId) ?? null;
    view = params.view === "archived" || (params.view !== "active" && requested && !requested.isActive)
      ? "archived"
      : "active";
    filteredUsers = usersWithPermissions
      .filter((item) => item.isActive === (view === "active"))
      .filter((item) => searchMatches(item, q));
    // A person is shown only when asked for by id: the page opens as the list,
    // and tapping someone opens them on their own, full width.
    selectedUser = params.userId ? filteredUsers.find((item) => item.id === params.userId) ?? null : null;

    if (selectedUser) {
      try {
        accessAudit = await prisma.userAccessAudit.findMany({
          where: { targetUserId: selectedUser.id },
          orderBy: { createdAt: "desc" },
          take: 12,
          select: {
            id: true,
            action: true,
            detail: true,
            createdAt: true,
            actorUser: { select: { name: true } },
          },
        });
      } catch {
        accessAudit = [];
      }
    }
  } catch (error) {
    console.error("[settings/users] failed to load", error);
    return (
      <section className="dc-card p-6 text-sm text-[var(--ink-muted)]">
        Couldn&apos;t load access controls. Try again.
      </section>
    );
  }

  const limitError = typeof params.limitError === "string" ? params.limitError : null;
  const tab = params.tab ?? "profile";

  // Archive step two: this person still has open work, so ask who takes it.
  const askHandover = params.handover === "1" && user.role === "ADMIN" && selectedUser !== null && selectedUser.isActive && selectedUser.id !== user.id;
  const pendingWork = askHandover && selectedUser ? await openWork(prisma, orgId, selectedUser.id) : null;
  const receivers = pendingWork && openWorkTotal(pendingWork) > 0
    ? await prisma.user.findMany({
        where: { orgId, isActive: true, role: { not: "TECHNICIAN_EXTERNAL" }, NOT: { id: selectedUser?.id } },
        orderBy: { name: "asc" },
        select: { id: true, name: true, role: true },
      })
    : [];

  function tabHref(t: string) {
    return `/settings/users?${new URLSearchParams({ ...(q && { q }), ...(view === "archived" && { view }), ...(selectedUser && { userId: selectedUser.id }), tab: t }).toString()}`;
  }

  const tabs = [
    { key: "profile", label: "Profile" },
    { key: "access", label: "Access" },
    { key: "security", label: "Security" },
    { key: "log", label: "Log" },
  ];

  return (
    <Disclosure>
    <div className="space-y-3">
      {limitError && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] text-red-400">
          {limitError}
        </p>
      )}

      {/* Add User — inline, toggled by client state */}
      <DisclosurePanel>
        <section className="dc-card p-3">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]/70">Add User</p>
            <DisclosureButton label="✕ Close" className="text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]" />
          </div>
          <InvitePanel inviteAction={inviteUser} roleOptions={roleOptions} />
          <div className="mt-3 border-t border-[var(--line)] pt-3">
            <p className="mb-2 text-[0.75rem] font-bold text-[var(--ink-muted)]/60">Or create directly</p>
            <form action={createUser} className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
              <input aria-label="Name" required name="name" placeholder="Name" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14" />
              <input aria-label="Email" required type="email" name="email" placeholder="Email" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14" />
              <input aria-label="Phone" name="phone" placeholder="Phone" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14" />
              <input aria-label="Password" required minLength={8} type="password" name="password" placeholder="Password (min 8)" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14" />
              <select aria-label="Role" name="role" defaultValue="OPS" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14">
                {roleOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <SubmitButton bare className="btn-premium rounded-lg px-3 py-1.5 text-[0.8125rem] text-white">Create</SubmitButton>
            </form>
          </div>
        </section>
      </DisclosurePanel>

      {/* The list, or one person: never both side by side */}
      <div className="space-y-3">

        {selectedUser ? (
          <Link
            href={`/settings/users${view === "archived" ? "?view=archived" : ""}`}
            className="inline-flex min-h-10 items-center gap-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            <span aria-hidden="true">←</span> All users
          </Link>
        ) : (
        <section className="dc-card">
          <div className="flex items-center justify-between border-b border-[var(--line)] px-3 py-2">
            <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]/70">Users</p>
            <DisclosureButton
              label="+ Add"
              openLabel="Close"
              className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1 text-[0.8125rem] font-semibold text-[var(--ink-muted)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
            />
          </div>
          <div className="grid grid-cols-2 border-b border-[var(--line)] text-center text-[0.8125rem] font-semibold">
            {([
              { key: "active", label: "Active", count: activeCount },
              { key: "archived", label: "Archived", count: archivedCount },
            ] as const).map((entry) => (
              <Link
                key={entry.key}
                href={`/settings/users${entry.key === "archived" ? "?view=archived" : ""}`}
                aria-current={view === entry.key ? "page" : undefined}
                className={`px-2 py-2 transition ${view === entry.key ? "border-b-2 border-[var(--accent)] text-[var(--ink)]" : "border-b-2 border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
              >
                {entry.label} <span className="tabular-nums text-[var(--ink-muted)]">{entry.count}</span>
              </Link>
            ))}
          </div>
          <form method="GET" className="flex gap-1 border-b border-[var(--line)] px-2 py-2">
            {view === "archived" ? <input type="hidden" name="view" value="archived" /> : null}
            <input
              name="q" aria-label="Search"
              defaultValue={q}
              placeholder="Search…"
              className="min-w-0 flex-1 rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50"
            />
            {q ? (
              <Link href={`/settings/users${view === "archived" ? "?view=archived" : ""}`} className="flex items-center rounded-md border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">✕</Link>
            ) : null}
          </form>
          <div className="divide-y divide-[var(--line)]">
            {filteredUsers.map((item) => (
              <Link
                key={item.id}
                href={`/settings/users?${new URLSearchParams({ ...(q && { q }), ...(view === "archived" && { view }), userId: item.id }).toString()}`}
                className="flex min-h-12 items-center gap-2.5 px-3 py-2.5 transition-colors hover:bg-[var(--panel-strong)]/40"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[0.8125rem] font-medium text-[var(--ink)]">{item.name}</p>
                  <p className="truncate text-[0.8125rem] text-[var(--ink-muted)]">{roleLabel(item.role)}, {item.email}</p>
                </div>
                {!item.isActive && (
                  <span className="shrink-0 rounded-full border border-[var(--line)] px-1.5 py-0.5 text-[0.75rem] text-[var(--ink-muted)]">Archived</span>
                )}
              </Link>
            ))}
            {filteredUsers.length === 0 && (
              <p className="px-3 py-5 text-center text-[0.8125rem] text-[var(--ink-muted)]">
                {q ? "No users found." : view === "archived" ? "No archived accounts. Archiving a user moves them here." : "No active users."}
              </p>
            )}
          </div>
        </section>
        )}

        {/* One person */}
        {selectedUser ? (
          <section className="dc-card">
            {/* User header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-[0.8125rem] font-semibold text-[var(--ink)]">{selectedUser.name}</p>
                <p className="truncate text-[0.8125rem] text-[var(--ink-muted)]">{selectedUser.email} · {roleLabel(selectedUser.role)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className={`rounded-full border px-2 py-0.5 text-[0.75rem] font-semibold ${selectedUser.isActive ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : "border-[var(--line)] text-[var(--ink-muted)]"}`}>
                  {selectedUser.isActive ? "Active" : "Archived"}
                </span>
                {user.role === "ADMIN" && selectedUser.id !== user.id && (
                  <RowActionsMenu label="User actions" size="compact">
                    {selectedUser.isActive ? (
                      <MenuDestructiveRow>
                        <form action={toggleUserActive}>
                          <input type="hidden" name="userId" value={selectedUser.id} />
                          <input type="hidden" name="q" value={q} />
                          <SubmitButton bare className="w-full text-left text-[0.75rem] text-red-600">Archive User</SubmitButton>
                        </form>
                      </MenuDestructiveRow>
                    ) : (
                      <div className="px-3 py-1">
                        <form action={toggleUserActive}>
                          <input type="hidden" name="userId" value={selectedUser.id} />
                          <input type="hidden" name="q" value={q} />
                          <MenuActionButton icon="save" tone="success">Reactivate user</MenuActionButton>
                        </form>
                      </div>
                    )}
                    <MenuDestructiveRow>
                      <form action={deleteUser}>
                        <input type="hidden" name="userId" value={selectedUser.id} />
                        <ConfirmSubmitButton
                          message={`Delete ${selectedUser.name}? This removes the account for good. It only works for an account with no history; anyone who has done work here is archived instead.`}
                          confirmLabel="Delete user"
                          className="w-full text-left text-[0.75rem] text-red-600"
                        >
                          Delete user
                        </ConfirmSubmitButton>
                      </form>
                    </MenuDestructiveRow>
                  </RowActionsMenu>
                )}
                <span className="text-[0.8125rem] text-[var(--ink-muted)]">
                  Last seen {formatDateTime(selectedUser.sessions[0]?.updatedAt ?? selectedUser.auditLogs[0]?.createdAt ?? selectedUser.updatedAt)}
                </span>
              </div>
            </div>

            {pendingWork && openWorkTotal(pendingWork) > 0 ? (
              <form action={toggleUserActive} className="space-y-2 border-b border-[var(--line)] bg-[var(--panel-strong)]/40 px-3 py-3">
                <input type="hidden" name="userId" value={selectedUser.id} />
                <input type="hidden" name="q" value={q} />
                <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">
                  {selectedUser.name} still has {describeOpenWork(pendingWork)}. Who takes over?
                </p>
                <p className="text-[0.8125rem] text-[var(--ink-muted)]">Finished work keeps {selectedUser.name}&apos;s name. Only open items move.</p>
                <div className="flex flex-wrap items-center gap-2">
                  <select name="handover" defaultValue="" aria-label="Who takes over" className="h-9 min-w-[12rem] rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 text-[0.8125rem] text-[var(--ink)]">
                    <option value="" disabled>Choose a person</option>
                    {receivers.map((item) => (
                      <option key={item.id} value={item.id}>{item.name} · {roleLabel(item.role)}</option>
                    ))}
                    <option value="none">Nobody: leave it in their name</option>
                  </select>
                  <SubmitButton bare className="btn-premium rounded-lg px-3 py-1.5 text-[0.8125rem]">Archive {selectedUser.name}</SubmitButton>
                  <Link href={`/settings/users?${new URLSearchParams({ ...(q && { q }), userId: selectedUser.id }).toString()}`} className="text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">Cancel</Link>
                </div>
              </form>
            ) : null}

            {/* Tab strip */}
            <div className="flex border-b border-[var(--line)]">
              {tabs.map(({ key, label }) => (
                <Link
                  key={key}
                  href={tabHref(key)}
                  className={`px-4 py-2.5 text-[0.8125rem] font-medium transition ${tab === key ? "border-b-2 border-[var(--accent)] text-[var(--ink)]" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
                >
                  {label}
                </Link>
              ))}
            </div>

            {/* Tab content */}
            <div className="p-3">
              {tab === "profile" && (
                <UserDetailsForm
                  id={selectedUser.id}
                  name={selectedUser.name}
                  email={selectedUser.email}
                  phone={selectedUser.phone}
                  action={updateUserDetails}
                />
              )}
              {tab === "access" && (
                <div className="space-y-4">
                  <UserAccessControlPanel
                    key={selectedUser.id}
                    userId={selectedUser.id}
                    queryText={q}
                    initialRole={selectedUser.role}
                    initialPermissions={selectedUser.permissionGrants.map((g) => g.permission)}
                    roleOptions={roleOptions}
                    roleDefaultPermissions={roleDefaults}
                    roleDefaultCapabilities={roleCapabilities}
                    permissions={permissionOptions}
                    saveAction={saveAccessChanges}
                  />
                  {user.role === "ADMIN" ? (
                    <section className="dc-card p-3">
                      <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]/70">Access mode</p>
                      <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">Read-only users can view but not change anything.</p>
                      <form action={setUserAccessMode} className="mt-2 flex flex-wrap items-center gap-2">
                        <input type="hidden" name="userId" value={selectedUser.id} />
                        <select
                          name="accessMode"
                          defaultValue={selectedUser.accessMode ?? "FULL"}
                          disabled={selectedUser.id === user.id}
                          className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/60 disabled:opacity-60"
                        >
                          <option value="FULL">Full access</option>
                          <option value="READ_ONLY">Read-only</option>
                        </select>
                        {selectedUser.id === user.id ? (
                          <span className="text-[0.75rem] text-[var(--ink-muted)]">You can&apos;t set yourself to read-only.</span>
                        ) : (
                          <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold">Update</SubmitButton>
                        )}
                      </form>
                    </section>
                  ) : null}
                </div>
              )}
              {tab === "security" && (
                <div className="space-y-4">
                  <UserPasswordResetForm userId={selectedUser.id} action={resetUserPassword} />
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
                    <div>
                      <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Two-step sign-in</p>
                      <p className="text-[0.8125rem] text-[var(--ink-muted)]">
                        {selectedUser.twoFactorEnabled ? "On. Switch it off if they have lost their phone." : "Off. They can turn it on in their own profile."}
                      </p>
                    </div>
                    {selectedUser.twoFactorEnabled && user.role === "ADMIN" ? (
                      <form action={resetUserTwoFactor}>
                        <input type="hidden" name="userId" value={selectedUser.id} />
                        <SubmitButton bare className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink)]">
                          Switch off
                        </SubmitButton>
                      </form>
                    ) : null}
                  </div>
                </div>
              )}
              {tab === "log" && (
                <div className="divide-y divide-[var(--line)]">
                  {accessAudit.length > 0 ? (
                    accessAudit.map((entry) => {
                      let detail = "";
                      try {
                        const parsed = entry.detail ? JSON.parse(entry.detail) as { added?: string[]; removed?: string[]; fromRole?: string; toRole?: string } : null;
                        const parts = [
                          parsed?.fromRole !== parsed?.toRole ? `Role → ${parsed?.toRole}` : null,
                          parsed?.added?.length ? `+${parsed.added.join(", ")}` : null,
                          parsed?.removed?.length ? `−${parsed.removed.join(", ")}` : null,
                        ].filter(Boolean);
                        detail = parts.join(" · ");
                      } catch {
                        detail = entry.detail ?? "";
                      }
                      return (
                        <div key={entry.id} className="py-2">
                          <p className="text-[0.8125rem] font-medium text-[var(--ink)]">{entry.action}</p>
                          <p className="mt-0.5 text-[0.8125rem] text-[var(--ink-muted)]">{entry.actorUser.name} · {formatEATDateTime(entry.createdAt)}</p>
                          {detail ? <p className="mt-0.5 text-[0.8125rem] text-[var(--ink-muted)]">{detail}</p> : null}
                        </div>
                      );
                    })
                  ) : (
                    <p className="py-4 text-center text-[0.8125rem] text-[var(--ink-muted)]">No access changes recorded yet.</p>
                  )}
                </div>
              )}
            </div>
          </section>
        ) : null}
      </div>
    </div>
    </Disclosure>
  );
}
