import { PrismaClient } from "@prisma/client";

/**
 * The organisation's main branch, created if it has none: the same rule as
 * ensureMainBranch in lib/branches/scope.ts, written against the plain client
 * the specs use. Jobs, invoices, payments, sales and the other branch-owned
 * records must have a branch (ADR-012), so a spec that seeds one directly
 * puts it here, as the app does for someone with no branch of their own.
 */
export async function e2eMainBranch(prisma: PrismaClient, orgId: string): Promise<string> {
  const main = await prisma.branch.findFirst({
    where: { orgId, isDefault: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  if (main) return main.id;
  const oldest = await prisma.branch.findFirst({ where: { orgId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } });
  if (oldest) {
    await prisma.branch.update({ where: { id: oldest.id }, data: { isDefault: true } });
    return oldest.id;
  }
  const id = `main_${orgId}`;
  await prisma.branch.upsert({ where: { id }, update: {}, create: { id, orgId, name: "Main branch", isDefault: true } });
  return id;
}
