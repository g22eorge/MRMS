import { prisma } from "@/lib/prisma";
import { EIS_ORG_ID } from "@/lib/org";
import { organisationFiles, unusedFiles } from "@/lib/workspace/stored-files";

/**
 * Remove an organisation and everything it owns.
 *
 * Only for a workspace whose own administrator asked for deletion: it must be
 * switched off and carry a deletion request, and it can never be the
 * operator's own organisation. Rows go table by table, retrying while one
 * table waits on another (a supplier cannot go before its purchase orders),
 * and the whole thing is one transaction: it removes everything or nothing.
 *
 * Its photo and logo files go last, once every record is out of the way and
 * before the transaction commits. If storage refuses, the records stay and the
 * deletion can be run again; the other order would lose the list of files.
 * A file in a store that is no longer connected cannot be deleted from here and
 * must not hold the rest up: it is returned in `filesLeft`, with any the store
 * did not confirm.
 *
 * Audit history is kept (owner 2026-12-08): the audit tables are skipped
 * here and none of them depends on the organisation or its accounts, which
 * leave their names on the entries (migration 20261208180000).
 */
export async function purgeOrganisation(orgId: string): Promise<{ removed: number; filesDeleted: number; filesLeft: string[] }> {
  if (orgId === EIS_ORG_ID) throw new Error("The operator's own organisation cannot be deleted.");

  const startedAt = Date.now();
  return prisma.$transaction(async (tx) => {
    // Locked, so a reactivation cannot slip in between this check and the deletion.
    const [org] = await tx.$queryRaw<Array<{ isActive: boolean; deletionRequestedAt: Date | null }>>`
      SELECT "isActive", "deletionRequestedAt" FROM "Organization" WHERE id = ${orgId} FOR UPDATE
    `;
    if (!org) throw new Error("Organisation not found.");
    if (org.isActive || !org.deletionRequestedAt) {
      throw new Error("Only a deactivated workspace with a deletion request can be deleted.");
    }
    const files = await organisationFiles(tx, orgId);
    const tables = await tx.$queryRaw<Array<{ table_name: string }>>`
      SELECT c.table_name
      FROM information_schema.columns c
      JOIN information_schema.tables t ON t.table_name = c.table_name AND t.table_schema = c.table_schema
      WHERE c.table_schema = 'public' AND c.column_name = 'orgId' AND t.table_type = 'BASE TABLE'
        AND c.table_name NOT IN ('SystemAuditEvent', 'AuditLog', 'UserAccessAudit')
    `;
    let removed = 0;
    let pending = tables.map((t) => t.table_name);
    for (let pass = 0; pass < 8 && pending.length > 0; pass += 1) {
      const blocked: string[] = [];
      for (const table of pending) {
        // A savepoint per table: a refused delete must not abort the transaction.
        await tx.$executeRawUnsafe("SAVEPOINT purge_step");
        try {
          removed += await tx.$executeRawUnsafe(`DELETE FROM "${table.replace(/"/g, '""')}" WHERE "orgId" = $1`, orgId);
          await tx.$executeRawUnsafe("RELEASE SAVEPOINT purge_step");
        } catch {
          await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT purge_step");
          blocked.push(table);
        }
      }
      if (blocked.length === pending.length) {
        throw new Error(`Some records are still referenced elsewhere (${blocked.slice(0, 4).join(", ")}). Nothing was deleted.`);
      }
      pending = blocked;
    }
    if (pending.length > 0) throw new Error("Some records could not be removed. Nothing was deleted.");
    await tx.organization.delete({ where: { id: orgId } });

    if (files.length === 0) return { removed, filesDeleted: 0, filesLeft: [] };
    // Files cannot be rolled back, so they are not started on without the time
    // to finish before the transaction runs out.
    if (Date.now() - startedAt > 60_000) throw new Error("Removing the records took too long. Nothing was deleted. Try again.");
    const { deleteStoredFiles } = await import("@/lib/blob-storage");
    try {
      const { deleted, left } = await deleteStoredFiles(await unusedFiles(tx, files));
      return { removed, filesDeleted: deleted, filesLeft: left };
    } catch (error) {
      console.error("[purge] file storage:", error);
      throw new Error("File storage did not finish, so the business was kept. Some of its photos may already be gone. Try again.");
    }
  }, { timeout: 115_000 });
}
