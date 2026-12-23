// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { pageAdmits } from "@/lib/nav/page-guards";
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
import { EXTRA_PERMISSIONS, PERSON_LIMITS } from "@/lib/permissions";
import { PersonLimitsForm } from "@/components/settings/PersonLimitsForm";
import { isPlatformAdminEmail } from "@/lib/platform-admin";
import { randomBytes } from "node:crypto";
import { disconnectGoogle } from "@/lib/auth/google";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { loadScreenWords, type ScreenWords } from "@/lib/trades/screen-words";
import { inviteSchema, INVITE_TTL_DAYS, type InviteState } from "@/lib/invites";
import { InvitePanel } from "@/components/settings/InvitePanel";
import { Disclosure, DisclosureButton, DisclosurePanel } from "@/components/shared/Disclosure";
import { RowActionsMenu, MenuActionButton, MenuActionLink, MenuDestructiveRow, MenuSection } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { DataTable } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { plainCode } from "@/lib/ui/plain-words";
import { checkUserLimit, claimSeat, planIncludes } from "@/lib/plan-limits";
import { linkOriginForOrg } from "@/lib/org-links";
import { assertOrgCanMutate } from "@/lib/org-write";
import { rateLimit } from "@/lib/rate-limit";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { flash } from "@/lib/flash";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { describeOpenWork, handOverOpenWork, openWork, openWorkTotal } from "@/lib/users/handover";
import { accessChangesKept } from "@/lib/users/user-history";
import { deleteUserAccount } from "@/lib/users/delete-user";
const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const labelClass = "block text-[0.8125rem] font-medium text-[var(--ink)]";
const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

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
    "can_generate_job_cards",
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
    "can_generate_job_cards",
    "can_assign_jobs",
    "can_view_approved_cost",
    "can_view_external_updates",
    "can_view_external_quotes",
    "can_review_external_bills",
  ],
  FINANCE: [
    "can_view_approved_cost",
    "can_view_external_quotes",
    "can_review_external_bills",
    "can_view_accounts_summary",
    "can_approve_invoices",
  ],
  SALES: [
    "can_intake",
    "can_manage_intake",
    "can_generate_job_cards",
    "can_view_approved_cost",
    "can_view_external_quotes",
  ],
  SALES_MANAGER: [
    "can_view_approved_cost",
    "can_view_accounts_summary",
    "can_approve_invoices",
    "can_create_leads",
    "can_view_all_sales",
    "can_create_quotations",
    "can_approve_quotations",
    "can_override_discount",
    "can_create_invoices",
    "can_set_targets",
    "can_view_team_targets",
  ],
  SALES_CORPORATE: [
    "can_create_leads",
    "can_create_quotations",
    "can_create_invoices",
  ],
  SALES_RETAIL: [
    "can_create_leads",
    "can_create_quotations",
    "can_open_pos_session",
  ],
  SALES_POS: [
    "can_open_pos_session",
  ],
  OPS: [
    "can_manage_intake",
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
  ],
  // Legacy alias.
  INTAKE: [
    "can_intake",
    "can_manage_intake",
    "can_generate_job_cards",
  ],
  TECHNICIAN_INTERNAL: [
    "can_run_internal_repairs",
    "can_view_external_updates",
  ],
  TECH_FIELD: [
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
  { key: "jobs_view", group: "Job Management", action: "View", label: "View jobs", description: "Open job queues and job detail screens.", mutable: false },
  { key: "jobs_assign", group: "Job Management", action: "Assign", label: "Assign jobs", description: "Assign jobs to internal or external technicians.", permission: "can_assign_jobs", mutable: true },
  { key: "jobs_create", group: "Job Management", action: "Create", label: "Create jobs", description: "Create intake jobs and convert requests into active jobs.", permission: "can_intake", mutable: true },
  { key: "intake_manage", group: "Intake Process", action: "Edit", label: "Manage intake", description: "Update intake funnel and intake stage ownership.", permission: "can_manage_intake", mutable: true },
  { key: "device_records", group: "Device Records", action: "Edit", label: "Update device records", description: "Edit serial, accessories, and condition records.", mutable: false },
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

/**
 * The roles in a trade's own words (lib/trades/screen-words): a garage's
 * "In-house mechanic" is the role repair calls "Internal Technician". The
 * roles themselves, and what each may do, are the same for every trade.
 */
function rolesInTradeWords(sw: ScreenWords): typeof roleOptions {
  if (!sw.staged) return roleOptions;
  const relabel: Partial<Record<Role, { label: string; description: string }>> = {
    [Role.TECH_MANAGER]: { label: `${sw.Worker} manager`, description: `${sw.Workers}' workload, turnaround and performance.` },
    [Role.TECH_FIELD]: { label: `Field ${sw.worker}`, description: "Site visits, deliveries and sign-offs." },
    [Role.TECHNICIAN_INTERNAL]: { label: `In-house ${sw.worker}`, description: "Works the jobs given to them, from start to handover." },
    [Role.TECHNICIAN_EXTERNAL]: { label: `Outside ${sw.worker}`, description: "Works the jobs sent out to them, without client details or billing." },
  };
  return roleOptions.map((o) => ({ ...o, ...(relabel[o.value] ?? {}) }));
}

function roleLabel(role: Role, options: typeof roleOptions = roleOptions) {
  if (role === "TECHNICIAN_INTERNAL") return "Internal Technician";
  if (role === "TECHNICIAN_EXTERNAL") return "External Technician";
  if (role === "FRONT_DESK" || role === "INTAKE") return "Front Desk";
  if (role === "OPS") return "Operations/Accounts";
  if (role === "MANAGER") return "Manager";
  if (role === "TECH_MANAGER") return "Tech Manager";
  if (role === "FINANCE") return "Finance";
  if (role === "SALES") return "Sales";
  const found = options.find((r) => r.value === role);
  if (found) return found.label;
  return "Admin";
}

function formatDateTime(value?: Date | null) {
  if (!value) return "No activity yet";
  return formatEATDateTime(value);
}

const isLimit = (value: string) => (PERSON_LIMITS as readonly string[]).includes(value);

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
  if (!pageAdmits("/settings/users", user)) {
    redirect("/dashboard");
  }
  const shownRoles = rolesInTradeWords(await loadScreenWords(orgId));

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
      where: { id: parsed.data.id, orgId: actorOrgId, deletedAt: null },
      select: { id: true, name: true, email: true, phone: true, branchId: true, branch: { select: { name: true } } },
    });
    if (!existing) return { error: "User not found" };

    // "" means no branch. Anything else must be a branch of this business
    // that is in use; a form that posts no branch field leaves it as it is.
    const branchField = formData.get("branchId");
    let nextBranchId = existing.branchId ?? null;
    let nextBranchName = existing.branch?.name ?? null;
    if (branchField !== null) {
      const wanted = String(branchField).trim();
      if (!wanted) {
        nextBranchId = null;
        nextBranchName = null;
      } else if (wanted !== existing.branchId) {
        const branch = await prisma.branch.findFirst({ where: { id: wanted, orgId: actorOrgId, isActive: true }, select: { id: true, name: true } });
        if (!branch) return { error: "Choose a branch from the list" };
        nextBranchId = branch.id;
        nextBranchName = branch.name;
      }
    }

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
      branch: (existing.branchId ?? null) !== nextBranchId,
    };

    if (!changed.name && !changed.email && !changed.phone && !changed.branch) {
      return { success: "No changes to save" };
    }

    await prisma.user.update({
      where: { id: parsed.data.id },
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        phone: nextPhone,
        branchId: nextBranchId,
      },
    });

    try {
      await prisma.userAccessAudit.create({
        data: {
          actorUserId: session.user.id,
          targetUserId: parsed.data.id,
          action: "USER_DETAILS_UPDATED",
          detail: JSON.stringify({
            from: { name: existing.name, email: existing.email, phone: existing.phone ?? null, branch: existing.branch?.name ?? null },
            to: { name: parsed.data.name, email: parsed.data.email, phone: nextPhone, branch: nextBranchName },
          }),
        },
      });
      // Settings → Audit reads the shared audit log, not this table.
      await writeSystemAuditEvent({
        orgId: actorOrgId, actorUserId: session.user.id, entityType: "User", entityId: parsed.data.id, action: "USER_DETAILS_UPDATED",
        summary: `Details changed for ${parsed.data.email}`,
        before: { name: existing.name, email: existing.email, phone: existing.phone ?? null, branch: existing.branch?.name ?? null },
        after: { name: parsed.data.name, email: parsed.data.email, phone: nextPhone, branch: nextBranchName },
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
    const target = await prisma.user.findFirst({ where: { id: targetId, orgId: actorOrgId, deletedAt: null }, select: { id: true, email: true } });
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

    const target = await prisma.user.findFirst({ where: { id: parsed.data.userId, orgId: actorOrgId, deletedAt: null }, select: { id: true, email: true } });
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
      await disconnectGoogle(tx, parsed.data.userId);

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
      await writeSystemAuditEvent({
        orgId: actorOrgId, actorUserId: session.user.id, entityType: "User", entityId: parsed.data.userId, action: "USER_PASSWORD_RESET",
        summary: `Password reset for ${target.email}; signed out everywhere`,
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
      where: { id: targetUserId, orgId: actorOrgId, deletedAt: null },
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
      // The person's limits are set in their own card and are left as they are.
      currentPermissionValues = rows.map((row) => row.permission).filter((value) => value && !isLimit(value));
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
      await tx.user.updateMany({ where: { id: targetUserId, orgId: actorOrgId, deletedAt: null }, data: { role: nextRole } });
      await tx.userPermission.deleteMany({ where: { userId: targetUserId, permission: { notIn: [...PERSON_LIMITS] } } });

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
    const existing = await prisma.user.findFirst({ where: { id: targetUserId, orgId: actorOrgId, deletedAt: null }, select: { id: true, accessMode: true } });
    if (!existing) return;
    const prev = (existing.accessMode as unknown as "FULL" | "READ_ONLY") ?? "FULL";
    if (prev === accessMode) return;
    await prisma.user.updateMany({ where: { id: targetUserId, orgId: actorOrgId, deletedAt: null }, data: { accessMode } });
    await prisma.userAccessAudit.create({
      data: { actorUserId: session.user.id, targetUserId, action: "ACCESS_MODE_UPDATED", detail: JSON.stringify({ from: prev, to: accessMode }) },
    }).catch(() => {});
    await writeSystemAuditEvent({
      orgId: actorOrgId, actorUserId: session.user.id, entityType: "User", entityId: targetUserId, action: "ACCESS_MODE_UPDATED",
      summary: accessMode === "READ_ONLY" ? "Made read-only" : "Given full access", before: { accessMode: prev }, after: { accessMode },
    });
    revalidatePath("/settings/users");
  }

  async function savePersonLimits(formData: FormData) {
    "use server";
    const { session, user: actor, orgId: actorOrgId, org } = await requireOrgSession();
    if (actor.role !== "ADMIN") return;
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const targetUserId = String(formData.get("userId") ?? "").trim();
    const target = await prisma.user.findFirst({
      where: { id: targetUserId, orgId: actorOrgId, deletedAt: null },
      select: { id: true, role: true, permissionGrants: { select: { permission: true } } },
    });
    // Limits never apply to an administrator; an outside technician sees no money at all.
    if (!target || target.role === "ADMIN" || target.role === "TECHNICIAN_EXTERNAL") return;

    const before = target.permissionGrants.map((grant) => grant.permission).filter(isLimit);
    const after = PERSON_LIMITS.filter((limit) => formData.get(limit) === "on") as string[];
    const added = after.filter((limit) => !before.includes(limit));
    const removed = before.filter((limit) => !after.includes(limit));
    const back = `/settings/users?${new URLSearchParams({ userId: targetUserId, tab: "access" }).toString()}`;
    if (!added.length && !removed.length) redirect(back);

    await prisma.$transaction([
      prisma.userPermission.deleteMany({ where: { userId: targetUserId, permission: { in: removed } } }),
      prisma.userPermission.createMany({ data: added.map((permission) => ({ userId: targetUserId, permission })), skipDuplicates: true }),
    ]);
    await prisma.userAccessAudit.create({
      data: { actorUserId: session.user.id, targetUserId, action: "LIMITS_UPDATED", detail: JSON.stringify({ added, removed }) },
    }).catch(() => {});
    await writeSystemAuditEvent({
      orgId: actorOrgId, actorUserId: session.user.id, entityType: "User", entityId: targetUserId, action: "USER_LIMITS_CHANGED",
      summary: `Limits updated (+${added.length} / -${removed.length})`, before: { limits: before }, after: { limits: after },
    });
    revalidatePath("/settings/users");
    redirect(flash(back, "Limits saved"));
  }

  async function toggleUserActive(formData: FormData) {
    "use server";
    const { user: actor, orgId: actorOrgId, session, org } = await requireOrgSession();
    if (actor.role !== "ADMIN") return;
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const targetId = String(formData.get("userId") ?? "").trim();
    const q = String(formData.get("q") ?? "").trim();
    if (!targetId || targetId === session.user.id) return; // can't deactivate yourself
    const target = await prisma.user.findFirst({ where: { id: targetId, orgId: actorOrgId, deletedAt: null }, select: { id: true, isActive: true } });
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
    const target = await prisma.user.findFirst({ where: { id: targetId, orgId: actorOrgId, deletedAt: null }, select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true } });
    if (!target) return;
    const back = `/settings/users?${new URLSearchParams({ userId: targetId }).toString()}`;
    if (isPlatformAdminEmail(target.email)) redirect(flash(back, "That account cannot be deleted here.", "failed"));

    // Access changes made to the account stay, with names kept on them; they
    // are also read first and copied into the deletion's own audit entry.
    const accessChanges = accessChangesKept(
      await prisma.userAccessAudit.findMany({
        where: { targetUserId: targetId },
        select: { action: true, detail: true, createdAt: true, actorUser: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
        take: 500,
      }),
    );

    // See lib/users/delete-user: an account with history keeps its name on
    // old records and loses everything that made it an account.
    const result = await deleteUserAccount(prisma, { orgId: actorOrgId, targetId });
    if (result.status === "NOT_FOUND") return;
    if (result.status === "OPEN_WORK") redirect(flash(back, result.message, "failed"));

    await writeSystemAuditEvent({
      orgId: actorOrgId,
      actorUserId: session.user.id,
      entityType: "User",
      entityId: targetId,
      action: "USER_DELETED",
      summary: result.keptForHistory
        ? `User ${target.name} deleted; name kept on old records (${result.history.slice(0, 3).join(", ")})`
        : `User ${target.name} deleted (no history)`,
      before: result.keptForHistory
        ? { name: target.name, role: target.role, isActive: target.isActive, createdAt: target.createdAt.toISOString() }
        : { name: target.name, email: target.email, role: target.role, isActive: target.isActive, createdAt: target.createdAt.toISOString(), accessChanges },
      after: result.keptForHistory ? { signIn: "removed", email: "removed", phone: "removed", access: "removed" } : null,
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

    const baseUrl = linkOriginForOrg(actorOrgId) || "http://localhost:3000";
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
    actorUser: { name: string } | null;
    actorUserName: string | null;
  }> = [];

  try {
    q = typeof params.q === "string" ? params.q.trim() : "";

    const users = await prisma.user.findMany({
      where: { orgId, deletedAt: null },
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
            actorUserName: true,
          },
        });
      } catch {
        accessAudit = [];
      }
    }
  } catch (error) {
    console.error("[settings/users] failed to load", error);
    return (
      <section className={cardClass}>
        <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">The users could not be loaded. Try again.</p>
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
    { key: "profile", label: "Details" },
    { key: "access", label: "Role and access" },
    { key: "security", label: "Password and sign-in" },
    { key: "log", label: "History" },
  ];

  type UserRow = (typeof filteredUsers)[number];

  const listHref = `/settings/users${view === "archived" ? "?view=archived" : ""}`;
  const userHref = (item: UserRow, openTab?: string) =>
    `/settings/users?${new URLSearchParams({ ...(q && { q }), ...(view === "archived" && { view }), userId: item.id, ...(openTab && { tab: openTab }) }).toString()}`;
  const lastSeen = (item: UserRow) =>
    formatDateTime(item.sessions[0]?.updatedAt ?? item.auditLogs[0]?.createdAt ?? item.updatedAt);

  const renderUserActions = (item: UserRow) => (
    <RowActionsMenu label={`Actions for ${item.name}`} size="compact">
      <ContactMenuItems phone={item.phone} email={item.email} />
      <MenuSection label="Account" />
      <MenuActionLink href={userHref(item)} icon="open">Open</MenuActionLink>
      <MenuActionLink href={userHref(item, "access")} icon="edit">Change role</MenuActionLink>
      <MenuActionLink href={userHref(item, "security")} icon="edit">Reset password</MenuActionLink>
      <MenuActionLink href={userHref(item, "log")} icon="quote">See history</MenuActionLink>
    </RowActionsMenu>
  );

  const addButtonClass = "btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold";
  // The branch box on a person's details (ADR-012).
  const branches = await prisma.branch.findMany({
    where: { orgId, isActive: true },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    select: { id: true, name: true, isDefault: true },
  });
  const selectedBranchId = selectedUser
    ? (await prisma.user.findFirst({ where: { id: selectedUser.id, orgId }, select: { branchId: true } }))?.branchId ?? null
    : null;

  const addButtonPhoneClass = "btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold";

  // The stored record of each access change, in words.
  const roleName = (value?: string) =>
    value && (Object.values(Role) as string[]).includes(value) ? roleLabel(value as Role, shownRoles) : value ?? "";
  const historyRows = accessAudit.map((entry) => {
    let detail = "";
    try {
      const parsed = entry.detail ? JSON.parse(entry.detail) as { added?: string[]; removed?: string[]; fromRole?: string; toRole?: string } : null;
      const parts = [
        parsed?.fromRole !== parsed?.toRole ? `Role changed to ${roleName(parsed?.toRole)}` : null,
        parsed?.added?.length ? `Added: ${parsed.added.map((item) => plainCode(item)).join(", ")}` : null,
        parsed?.removed?.length ? `Removed: ${parsed.removed.map((item) => plainCode(item)).join(", ")}` : null,
      ].filter(Boolean);
      detail = parts.join(". ");
    } catch {
      detail = entry.detail ?? "";
    }
    return { id: entry.id, what: plainCode(entry.action), by: entry.actorUser?.name ?? entry.actorUserName ?? "Removed account", at: entry.createdAt, detail };
  });

  return (
    <Disclosure>
    <section className="space-y-4">
      {limitError && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] text-red-700 dark:text-red-400">
          {limitError}
        </p>
      )}

      {/* Add a user: opened by the main button, client state only */}
      <DisclosurePanel>
        <div className={cardClass}>
          <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
            <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Add a user now</p>
            <DisclosureButton label="Close" className="text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]" />
          </div>
          <form action={createUser} className="space-y-3 px-4 py-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="new-user-name" className={labelClass}>Name *</label>
                <input id="new-user-name" required name="name" autoComplete="off" className={field} />
              </div>
              <div className="space-y-1">
                <label htmlFor="new-user-email" className={labelClass}>Email *</label>
                <input id="new-user-email" required type="email" name="email" autoComplete="off" className={field} />
              </div>
              <div className="space-y-1">
                <label htmlFor="new-user-phone" className={labelClass}>Phone</label>
                <input id="new-user-phone" name="phone" autoComplete="off" className={field} />
              </div>
              <div className="space-y-1">
                <label htmlFor="new-user-role" className={labelClass}>Role</label>
                <select id="new-user-role" name="role" defaultValue="OPS" className={field}>
                  {shownRoles.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="new-user-password" className={labelClass}>Password (8 or more characters) *</label>
                <input id="new-user-password" required minLength={8} type="password" name="password" autoComplete="new-password" className={field} />
              </div>
            </div>
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">
              They are asked to choose their own password the first time they sign in.
            </p>
            <SubmitButton bare className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">Create</SubmitButton>
          </form>
        </div>
        <InvitePanel inviteAction={inviteUser} roleOptions={shownRoles} />
      </DisclosurePanel>

      {/* The list, or one person: never both */}
      {selectedUser ? (
        <>
          <RecordActionBar
            backHref={listHref}
            title={selectedUser.name}
            status={selectedUser.isActive ? { label: "Active", tone: "success" } : { label: "Archived", tone: "neutral" }}
            overflow={user.role === "ADMIN" && selectedUser.id !== user.id ? (
              <RowActionsMenu label="User actions" size="compact">
                {selectedUser.isActive ? (
                  <MenuDestructiveRow>
                    <form action={toggleUserActive}>
                      <input type="hidden" name="userId" value={selectedUser.id} />
                      <input type="hidden" name="q" value={q} />
                      <SubmitButton bare className="w-full text-left text-[0.8125rem] text-red-600 dark:text-red-400">Archive user</SubmitButton>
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
                      message={`Delete ${selectedUser.name}? Their sign-in, email, phone and access are removed for good and they leave every user list. Jobs, invoices and other records they made keep their name.`}
                      confirmLabel="Delete user"
                      className="w-full text-left text-[0.8125rem] text-red-600 dark:text-red-400"
                    >
                      Delete user
                    </ConfirmSubmitButton>
                  </form>
                </MenuDestructiveRow>
              </RowActionsMenu>
            ) : undefined}
          />

          {pendingWork && openWorkTotal(pendingWork) > 0 ? (
            <div className={cardClass}>
              <p className={cardHead}>Who takes over?</p>
              <form action={toggleUserActive} className="space-y-3 px-4 py-3">
                <input type="hidden" name="userId" value={selectedUser.id} />
                <input type="hidden" name="q" value={q} />
                <p className="text-[0.8125rem] text-[var(--ink)]">
                  {selectedUser.name} still has {describeOpenWork(pendingWork)}.
                </p>
                <p className="text-[0.8125rem] text-[var(--ink-muted)]">Finished work keeps {selectedUser.name}&apos;s name. Only open items move.</p>
                <div className="space-y-1">
                  <label htmlFor="handover-to" className={labelClass}>Who takes over</label>
                  <select id="handover-to" name="handover" defaultValue="" className={`${field} max-w-xs`}>
                    <option value="" disabled>Choose a person</option>
                    {receivers.map((item) => (
                      <option key={item.id} value={item.id}>{item.name} ({roleLabel(item.role, shownRoles)})</option>
                    ))}
                    <option value="none">Nobody: leave it in their name</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SubmitButton bare className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">Archive {selectedUser.name}</SubmitButton>
                  <Link href={`/settings/users?${new URLSearchParams({ ...(q && { q }), userId: selectedUser.id }).toString()}`} className="btn-premium-secondary rounded-lg px-3 py-2 text-[0.8125rem] font-semibold">Cancel</Link>
                </div>
              </form>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-4">
              <div className={cardClass}>
                <nav aria-label="Parts of this user" className="flex flex-wrap items-center gap-x-0.5 px-2">
                  {tabs.map(({ key, label }) => (
                    <Link
                      key={key}
                      href={tabHref(key)}
                      aria-current={tab === key ? "page" : undefined}
                      className={`relative inline-flex items-center whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${tab === key ? "text-[var(--ink)] after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[var(--accent)]" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
                    >
                      {label}
                    </Link>
                  ))}
                </nav>
              </div>

              {tab === "profile" && (
                <div className={cardClass}>
                  <p className={cardHead}>Name and contact</p>
                  <div className="px-4 py-3">
                    <UserDetailsForm
                      // React resets a form to its first values after a save; a new
                      // key once the saved values arrive shows what was saved.
                      key={[selectedUser.id, selectedUser.name, selectedUser.email, selectedUser.phone, selectedBranchId].join("|")}
                      id={selectedUser.id}
                      name={selectedUser.name}
                      email={selectedUser.email}
                      phone={selectedUser.phone}
                      branchId={selectedBranchId}
                      branches={branches}
                      action={updateUserDetails}
                    />
                  </div>
                </div>
              )}

              {tab === "access" && (
                <>
                  <div className={cardClass}>
                    <p className={cardHead}>Role</p>
                    <div className="px-4 py-3">
                      <UserAccessControlPanel
                        key={selectedUser.id}
                        userId={selectedUser.id}
                        queryText={q}
                        initialRole={selectedUser.role}
                        initialPermissions={selectedUser.permissionGrants.map((g) => g.permission).filter((value) => !isLimit(value))}
                        roleOptions={shownRoles}
                        roleDefaultPermissions={roleDefaults}
                        roleDefaultCapabilities={roleCapabilities}
                        permissions={permissionOptions}
                        saveAction={saveAccessChanges}
                      />
                    </div>
                  </div>
                  {user.role === "ADMIN" && selectedUser.role !== "TECHNICIAN_EXTERNAL" ? (
                    <div className={cardClass}>
                      <p className={cardHead}>Limits</p>
                      {selectedUser.role === "ADMIN" ? (
                        <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">Administrators have no limits.</p>
                      ) : (
                        <PersonLimitsForm
                          // A new key once the saved limits arrive shows what was saved.
                          key={[selectedUser.id, ...selectedUser.permissionGrants.map((g) => g.permission).filter(isLimit).sort()].join("|")}
                          userId={selectedUser.id}
                          limits={selectedUser.permissionGrants.map((g) => g.permission).filter(isLimit)}
                          action={savePersonLimits}
                          fieldClass={field}
                          labelClass={labelClass}
                        />
                      )}
                    </div>
                  ) : null}
                  {user.role === "ADMIN" ? (
                    <div className={cardClass}>
                      <p className={cardHead}>View only</p>
                      <form action={setUserAccessMode} className="space-y-3 px-4 py-3">
                        <input type="hidden" name="userId" value={selectedUser.id} />
                        <p className="text-[0.8125rem] text-[var(--ink-muted)]">A view only user can look at everything their role allows but cannot change anything.</p>
                        <div className="space-y-1">
                          <label htmlFor="access-mode" className={labelClass}>What they can do</label>
                          <select
                            id="access-mode"
                            name="accessMode"
                            defaultValue={selectedUser.accessMode ?? "FULL"}
                            disabled={selectedUser.id === user.id}
                            className={`${field} max-w-xs disabled:opacity-60`}
                          >
                            <option value="FULL">View and change</option>
                            <option value="READ_ONLY">View only</option>
                          </select>
                        </div>
                        {selectedUser.id === user.id ? (
                          <p className="text-[0.8125rem] text-[var(--ink-muted)]">You cannot set yourself to view only.</p>
                        ) : (
                          <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">Update</SubmitButton>
                        )}
                      </form>
                    </div>
                  ) : null}
                </>
              )}

              {tab === "security" && (
                <>
                  <div className={cardClass}>
                    <p className={cardHead}>Reset password</p>
                    <div className="px-4 py-3">
                      <UserPasswordResetForm userId={selectedUser.id} action={resetUserPassword} />
                    </div>
                  </div>
                  <div className={cardClass}>
                    <p className={cardHead}>Two-step sign-in</p>
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <p className="min-w-0 text-[0.8125rem] text-[var(--ink-muted)]">
                        {selectedUser.twoFactorEnabled ? "On. Switch it off if they have lost their phone." : "Off. They can turn it on in their own profile."}
                      </p>
                      {selectedUser.twoFactorEnabled && user.role === "ADMIN" ? (
                        <form action={resetUserTwoFactor}>
                          <input type="hidden" name="userId" value={selectedUser.id} />
                          <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">
                            Switch off
                          </SubmitButton>
                        </form>
                      ) : null}
                    </div>
                  </div>
                </>
              )}

              {tab === "log" && (
                <div className={cardClass}>
                  <p className={cardHead}>Changes to this person&apos;s access</p>
                  <DataTable
                    frameless
                    rows={historyRows}
                    getRowKey={(entry) => entry.id}
                    empty="No access changes recorded yet."
                    columns={[
                      {
                        key: "what",
                        header: "What changed",
                        cell: (entry) => (
                          <div className="min-w-0">
                            <p className="font-medium text-[var(--ink)]">{entry.what}</p>
                            {entry.detail ? <p className="text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{entry.detail}</p> : null}
                          </div>
                        ),
                      },
                      {
                        key: "by",
                        header: "Changed by",
                        className: "text-[var(--ink)]",
                        cell: (entry) => entry.by,
                      },
                      {
                        key: "at",
                        header: "When",
                        className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]",
                        cell: (entry) => formatEATDateTime(entry.at),
                      },
                    ]}
                    renderMobileCard={(entry) => (
                      <div className="px-4 py-3">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="min-w-0 font-medium text-[var(--ink)] [overflow-wrap:anywhere]">{entry.what}</p>
                          <p className="shrink-0 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{formatEATDateTime(entry.at)}</p>
                        </div>
                        <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                          By {entry.by}{entry.detail ? `. ${entry.detail}` : ""}
                        </p>
                      </div>
                    )}
                  />
                </div>
              )}
            </div>

            <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
              <RecordSummaryRail
                headline={{ label: "Role", value: roleLabel(selectedUser.role, shownRoles) }}
                rows={[
                  { label: "Email", value: <span className="[overflow-wrap:anywhere]">{selectedUser.email}</span> },
                  { label: "Can change things", value: selectedUser.accessMode === "READ_ONLY" ? "No, view only" : "Yes" },
                  { label: "Two-step sign-in", value: selectedUser.twoFactorEnabled ? "On" : "Off" },
                  { label: "Last seen", value: lastSeen(selectedUser) },
                  { label: "Added", value: formatEATDateTime(selectedUser.createdAt) },
                ]}
              />
            </div>
          </div>
        </>
      ) : (
        <>
          <DocListToolbar
            action="/settings/users"
            q={q}
            hidden={{ view: view === "archived" ? "archived" : "" }}
            clearHref={listHref}
            label="Search users"
            placeholder="Search by name, email, phone or role"
            phonePlaceholder="Search users"
            navLabel="Choose which users"
            tabs={([
              { key: "active", label: "Active", count: activeCount },
              { key: "archived", label: "Archived", count: archivedCount },
            ] as const).map((entry) => ({
              key: entry.key,
              label: entry.label,
              count: entry.count,
              href: `/settings/users${entry.key === "archived" ? "?view=archived" : ""}`,
              active: view === entry.key,
            }))}
            primary={<DisclosureButton label="Add" openLabel="Close" className={addButtonClass} />}
            phonePrimary={<DisclosureButton label="Add" openLabel="Close" className={addButtonPhoneClass} />}
          />

          <DataTable
            stickyHeader
            rows={filteredUsers}
            getRowKey={(item) => item.id}
            empty={q ? "No users found." : view === "archived" ? "No archived accounts. Archiving a user moves them here." : "No active users."}
            actions={renderUserActions}
            columns={[
              {
                key: "name",
                header: "Name",
                className: "min-w-[13rem]",
                cell: (item) => (
                  <div className="min-w-0">
                    <Link href={userHref(item)} className="font-semibold text-[var(--ink)] hover:underline [overflow-wrap:anywhere]">{item.name}</Link>
                    <p className="text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{item.email}</p>
                  </div>
                ),
              },
              {
                key: "role",
                header: "Role",
                cell: (item) => (
                  <div className="flex flex-wrap items-center gap-1.5 text-[var(--ink)]">
                    {roleLabel(item.role, shownRoles)}
                    {item.accessMode === "READ_ONLY" ? <StatusBadge tone="neutral">View only</StatusBadge> : null}
                  </div>
                ),
              },
              {
                key: "phone",
                header: "Phone",
                className: "whitespace-nowrap",
                cell: (item) => <PhoneLinks phone={item.phone} />,
              },
              {
                key: "twoStep",
                header: "Two-step sign-in",
                headerClassName: "hidden xl:table-cell",
                className: "hidden text-[var(--ink-muted)] xl:table-cell",
                cell: (item) => (item.twoFactorEnabled ? "On" : "Off"),
              },
              {
                key: "seen",
                header: "Last seen",
                className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]",
                cell: (item) => lastSeen(item),
              },
            ]}
            renderMobileCard={(item) => (
              <div className="flex items-center gap-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link href={userHref(item)} className="block min-w-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{item.name}</p>
                    <p className="shrink-0 text-[0.75rem] text-[var(--ink-muted)]">{roleLabel(item.role, shownRoles)}</p>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                    {item.email}{item.accessMode === "READ_ONLY" ? ", view only" : ""}
                  </p>
                  </Link>
                  {item.phone ? (
                    <div className="mt-1">
                      <PhoneLinks phone={item.phone} />
                    </div>
                  ) : null}
                </div>
                <div className="shrink-0">{renderUserActions(item)}</div>
              </div>
            )}
          />
        </>
      )}
    </section>
    </Disclosure>
  );
}
