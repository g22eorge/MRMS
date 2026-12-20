// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireOrgSession } from "@/lib/org-context";
import { prisma } from "@/lib/prisma";
import { EXTRA_PERMISSIONS } from "@/lib/permissions";
import { assertOrgCanMutate } from "@/lib/org-write";
import { DataTable } from "@/components/ui/DataTable";
import { RowActionsMenu, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { Disclosure, DisclosureButton, DisclosurePanel } from "@/components/shared/Disclosure";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { flash } from "@/lib/flash";
import { recordAudit } from "@/lib/audit/record";
import { plainCode } from "@/lib/ui/plain-words";
import { readFailed } from "@/lib/read-failed";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const labelClass = "block text-[0.8125rem] font-medium text-[var(--ink)]";
const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

type SearchParams = { groupId?: string; new?: string };

const createGroupSchema = z.object({
  name: z.string().min(2).max(60),
  description: z.string().max(240).optional().or(z.literal("")),
});

const updateGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2).max(60),
  description: z.string().max(240).optional().or(z.literal("")),
});

const updateMembersSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
});

export default async function GroupsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user, orgId } = await requireOrgSession();
  if (user.role !== "ADMIN") redirect("/dashboard");

  async function createGroupAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (user.role !== "ADMIN") redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const parsed = createGroupSchema.safeParse({
      name: String(formData.get("name") ?? "").trim(),
      description: String(formData.get("description") ?? "").trim(),
    });
    if (!parsed.success) return;

    const created = await prisma.userGroup.create({
      data: {
        orgId,
        name: parsed.data.name,
        description: parsed.data.description ? parsed.data.description : null,
      },
      select: { id: true },
    });
    await recordAudit({ orgId: orgId, actorUserId: user.id, entityType: "UserGroup", entityId: created.id, action: "GROUP_CREATED", summary: `Group ${parsed.data.name} created` });

    revalidatePath("/settings/groups");
    redirect(flash(`/settings/groups?${new URLSearchParams({ groupId: created.id }).toString()}`, "Group created"));
  }

  async function updateGroupAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (user.role !== "ADMIN") redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const parsed = updateGroupSchema.safeParse({
      id: String(formData.get("id") ?? "").trim(),
      name: String(formData.get("name") ?? "").trim(),
      description: String(formData.get("description") ?? "").trim(),
    });
    if (!parsed.success) return;

    const renamed = await prisma.userGroup.updateMany({
      where: { id: parsed.data.id, orgId },
      data: {
        name: parsed.data.name,
        description: parsed.data.description ? parsed.data.description : null,
      },
    });
    if (renamed.count > 0) {
      await recordAudit({ orgId: orgId, actorUserId: user.id, entityType: "UserGroup", entityId: parsed.data.id, action: "GROUP_UPDATED", summary: `Group details changed: ${parsed.data.name}` });
    }

    revalidatePath("/settings/groups");
    redirect(flash(`/settings/groups?${new URLSearchParams({ groupId: parsed.data.id }).toString()}`, "Group updated"));
  }

  async function deleteGroupAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (user.role !== "ADMIN") redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const id = String(formData.get("id") ?? "").trim();
    if (!id) return;
    const doomed = await prisma.userGroup.findFirst({ where: { id, orgId }, select: { name: true } });
    const removed = await prisma.userGroup.deleteMany({ where: { id, orgId } });
    if (removed.count > 0) {
      await recordAudit({ orgId: orgId, actorUserId: user.id, entityType: "UserGroup", entityId: id, action: "GROUP_DELETED", summary: `Group ${doomed?.name ?? id} deleted` });
    }
    revalidatePath("/settings/groups");
    redirect(flash("/settings/groups", "Group deleted"));
  }

  async function saveGroupPermissionsAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (user.role !== "ADMIN") redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const id = String(formData.get("id") ?? "").trim();
    if (!id) return;

    const perms = formData
      .getAll("permissions")
      .map((v) => String(v).trim())
      .filter((v): v is (typeof EXTRA_PERMISSIONS)[number] => EXTRA_PERMISSIONS.includes(v as (typeof EXTRA_PERMISSIONS)[number]));

    const group = await prisma.userGroup.findFirst({ where: { id, orgId }, select: { id: true } });
    if (!group) return;

    await prisma.$transaction(async (tx) => {
      await tx.userGroupPermission.deleteMany({ where: { groupId: id } });
      if (perms.length > 0) {
        await tx.userGroupPermission.createMany({
          data: perms.map((permission) => ({ groupId: id, permission })),
        });
      }
      // What a group may do decides what its members may do; the record is
      // written with the change, so one cannot exist without the other.
      await recordAudit(
        { orgId, actorUserId: user.id, entityType: "UserGroup", entityId: id, action: "GROUP_PERMISSIONS_CHANGED", summary: `Group permissions set to: ${perms.join(", ") || "none"}`, after: { permissions: perms } },
        tx,
      );
    });

    revalidatePath("/settings/groups");
    redirect(flash(`/settings/groups?${new URLSearchParams({ groupId: id }).toString()}`, "Group permissions saved"));
  }

  async function addMemberAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (user.role !== "ADMIN") redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const parsed = updateMembersSchema.safeParse({
      id: String(formData.get("id") ?? "").trim(),
      userId: String(formData.get("userId") ?? "").trim(),
    });
    if (!parsed.success) return;

    const group = await prisma.userGroup.findFirst({ where: { id: parsed.data.id, orgId }, select: { id: true } });
    if (!group) return;
    const targetUser = await prisma.user.findFirst({ where: { id: parsed.data.userId, orgId }, select: { id: true } });
    if (!targetUser) return;

    const added = await prisma.userGroupMember.create({ data: { groupId: group.id, userId: targetUser.id } }).catch(readFailed("(app)/settings/groups/page.tsx", null));
    if (added) {
      await recordAudit({ orgId: orgId, actorUserId: user.id, entityType: "UserGroup", entityId: group.id, action: "GROUP_MEMBER_ADDED", summary: "Member added to group", after: { userId: targetUser.id } });
    }
    revalidatePath("/settings/groups");
    redirect(flash(`/settings/groups?${new URLSearchParams({ groupId: group.id }).toString()}`, "Member added"));
  }

  async function removeMemberAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    if (user.role !== "ADMIN") redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const id = String(formData.get("id") ?? "").trim();
    const memberId = String(formData.get("memberId") ?? "").trim();
    if (!id || !memberId) return;

    const group = await prisma.userGroup.findFirst({ where: { id, orgId }, select: { id: true } });
    if (!group) return;
    const member = await prisma.userGroupMember.findFirst({ where: { id: memberId, groupId: group.id }, select: { userId: true } });
    const dropped = await prisma.userGroupMember.deleteMany({ where: { id: memberId, groupId: group.id } });
    if (dropped.count > 0) {
      await recordAudit({ orgId: orgId, actorUserId: user.id, entityType: "UserGroup", entityId: group.id, action: "GROUP_MEMBER_REMOVED", summary: "Member removed from group", before: { userId: member?.userId ?? null } });
    }
    revalidatePath("/settings/groups");
    redirect(flash(`/settings/groups?${new URLSearchParams({ groupId: group.id }).toString()}`, "Member removed"));
  }

  const params = await searchParams;
  const groups = await prisma.userGroup.findMany({
    where: { orgId },
    orderBy: [{ name: "asc" }],
    select: {
      id: true,
      name: true,
      description: true,
      _count: { select: { members: true, permissions: true } },
    },
  }).catch(readFailed("(app)/settings/groups/page.tsx", []));

  const selectedId = typeof params.groupId === "string" ? params.groupId : null;
  const selected = selectedId ? groups.find((g) => g.id === selectedId) ?? null : groups[0] ?? null;

  const [selectedMembers, selectedPerms, users] = selected
    ? await Promise.all([
        prisma.userGroupMember.findMany({
          where: { groupId: selected.id },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: { id: true, user: { select: { id: true, name: true, email: true } } },
        }).catch(readFailed("(app)/settings/groups/page.tsx", [])),
        prisma.userGroupPermission.findMany({ where: { groupId: selected.id }, select: { permission: true } }).catch(readFailed("(app)/settings/groups/page.tsx", [])),
        prisma.user.findMany({ where: { orgId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true }, take: 300 }),
      ])
    : [[], [], []];

  const selectedPermSet = new Set(selectedPerms.map((p) => p.permission));

  const groupHref = (id: string) => `/settings/groups?${new URLSearchParams({ groupId: id }).toString()}`;
  const groupFacts = (g: (typeof groups)[number]) =>
    `${g._count.members} ${g._count.members === 1 ? "person" : "people"}, allows ${g._count.permissions} ${g._count.permissions === 1 ? "thing" : "things"}`;

  type Member = (typeof selectedMembers)[number];
  const renderMemberActions = (m: Member) =>
    selected ? (
      <RowActionsMenu label="Member actions" size="compact">
        <MenuDestructiveRow>
          <form action={removeMemberAction}>
            <input type="hidden" name="id" value={selected.id} />
            <input type="hidden" name="memberId" value={m.id} />
            <SubmitButton bare className="w-full text-left text-[0.8125rem] text-red-600 dark:text-red-400">Remove from group</SubmitButton>
          </form>
        </MenuDestructiveRow>
      </RowActionsMenu>
    ) : null;

  return (
    <Disclosure>
    <section className="space-y-4">
      <div className={`${cardClass} flex flex-wrap items-center gap-2 px-3 py-2`}>
        <div className="ml-auto">
          <DisclosureButton
            label="New group"
            openLabel="Close"
            className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold"
            openClassName="btn-premium-secondary rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold"
          />
        </div>
      </div>

      <DisclosurePanel>
        <div className={cardClass}>
          <p className={cardHead}>New group</p>
          <form action={createGroupAction} className="space-y-3 px-4 py-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="new-group-name" className={labelClass}>Group name *</label>
                <input id="new-group-name" name="name" required autoComplete="off" className={field} />
              </div>
              <div className="space-y-1">
                <label htmlFor="new-group-description" className={labelClass}>What it is for</label>
                <input id="new-group-description" name="description" autoComplete="off" className={field} />
              </div>
            </div>
            <SubmitButton bare className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">Create group</SubmitButton>
          </form>
        </div>
      </DisclosurePanel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="min-w-0 lg:self-start">
          <div className={cardClass}>
            <p className={cardHead}>Groups</p>
            <DataTable
              frameless
              hideHeader
              rows={groups}
              getRowKey={(g) => g.id}
              empty="No groups yet."
              rowClassName={(g) => (selected?.id === g.id ? "bg-[var(--panel-strong)]" : undefined)}
              columns={[
                {
                  key: "group",
                  header: "Group",
                  cell: (g) => (
                    <div className="min-w-0">
                      <Link
                        href={groupHref(g.id)}
                        aria-current={selected?.id === g.id ? "true" : undefined}
                        className="font-semibold text-[var(--ink)] hover:underline [overflow-wrap:anywhere]"
                      >
                        {g.name}
                      </Link>
                      <p className="text-[0.75rem] text-[var(--ink-muted)]">{groupFacts(g)}</p>
                    </div>
                  ),
                },
              ]}
              renderMobileCard={(g) => (
                <Link href={groupHref(g.id)} aria-current={selected?.id === g.id ? "true" : undefined} className={`block px-4 py-3 ${selected?.id === g.id ? "bg-[var(--panel-strong)]" : ""}`}>
                  <p className="text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{g.name}</p>
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">{groupFacts(g)}</p>
                </Link>
              )}
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {selected ? (
            <>
              <div className={cardClass}>
                <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-1.5">
                  <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Group details</p>
                  <RowActionsMenu label="Group actions" size="compact">
                    <MenuDestructiveRow>
                      <form action={deleteGroupAction}>
                        <input type="hidden" name="id" value={selected.id} />
                        <SubmitButton bare className="w-full text-left text-[0.8125rem] text-red-600 dark:text-red-400">Delete group</SubmitButton>
                      </form>
                    </MenuDestructiveRow>
                  </RowActionsMenu>
                </div>
                <form action={updateGroupAction} className="space-y-3 px-4 py-3">
                  <input type="hidden" name="id" value={selected.id} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor="group-name" className={labelClass}>Group name *</label>
                      <input id="group-name" name="name" defaultValue={selected.name} required autoComplete="off" className={field} />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="group-description" className={labelClass}>What it is for</label>
                      <input id="group-description" name="description" defaultValue={selected.description ?? ""} autoComplete="off" className={field} />
                    </div>
                  </div>
                  <SubmitButton bare className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">Save group</SubmitButton>
                </form>
              </div>

              <div className={cardClass}>
                <p className={cardHead}>People in this group</p>
                <form action={addMemberAction} className="space-y-1 border-b border-[var(--line)] px-4 py-3">
                  <input type="hidden" name="id" value={selected.id} />
                  <label htmlFor="group-add-user" className={labelClass}>Add a person</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <select id="group-add-user" name="userId" className={`${field} min-w-0 max-w-sm flex-1`}>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                      ))}
                    </select>
                    <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">Add to group</SubmitButton>
                  </div>
                </form>
                <DataTable
                  frameless
                  rows={selectedMembers}
                  getRowKey={(m) => m.id}
                  empty="Nobody is in this group yet."
                  columns={[
                    {
                      key: "user",
                      header: "Name",
                      className: "font-medium text-[var(--ink)]",
                      cell: (m) => m.user.name,
                    },
                    {
                      key: "email",
                      header: "Email",
                      className: "text-[var(--ink-muted)] [overflow-wrap:anywhere]",
                      cell: (m) => m.user.email,
                    },
                  ]}
                  actions={renderMemberActions}
                  renderMobileCard={(m) => (
                    <div className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="font-medium text-[var(--ink)] [overflow-wrap:anywhere]">{m.user.name}</p>
                        <p className="text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{m.user.email}</p>
                      </div>
                      <div className="shrink-0">{renderMemberActions(m)}</div>
                    </div>
                  )}
                />
              </div>

              <div className={cardClass}>
                <p className={cardHead}>What people in this group can do</p>
                <form action={saveGroupPermissionsAction} className="space-y-3 px-4 py-3">
                  <input type="hidden" name="id" value={selected.id} />
                  <p className="text-[0.8125rem] text-[var(--ink-muted)]">Everyone in this group can do what is ticked here.</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {EXTRA_PERMISSIONS.map((perm) => (
                      <label key={perm} className="flex items-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]">
                        <input type="checkbox" name="permissions" value={perm} defaultChecked={selectedPermSet.has(perm)} />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{plainCode(perm)}</span>
                      </label>
                    ))}
                  </div>
                  <SubmitButton bare className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">Save what they can do</SubmitButton>
                </form>
              </div>
            </>
          ) : groups.length > 0 ? (
            <div className={cardClass}>
              <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">Choose a group from the list.</p>
            </div>
          ) : null}
        </div>
      </div>
    </section>
    </Disclosure>
  );
}
