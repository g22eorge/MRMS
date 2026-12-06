import { redirect } from "next/navigation";
import { prisma, toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { BranchList } from "./BranchList";

export const dynamic = "force-dynamic";

export default async function BranchesPage() {
  const { user, orgId } = await requireOrgSession();
  if (!can.manageUsers(user)) redirect("/settings");

  const branches = await prisma.branch.findMany({
    where: { orgId },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    include: {
      _count: { select: { users: true, jobs: true } },
    },
  });

  return (
    <div className="max-w-3xl space-y-4">
      <BranchList branches={toClientSafe(branches)} />
    </div>
  );
}
