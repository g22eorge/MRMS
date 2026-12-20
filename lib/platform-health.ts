import { tableExists } from "@/lib/db-introspect";
import { prisma } from "@/lib/prisma";

export const PLATFORM_CRON_ENDPOINTS = [
  { name: "WhatsApp retry", path: "/api/cron/whatsapp-retry", schedule: "0 7 * * *", label: "Daily 07:00" },
  { name: "Data heal", path: "/api/cron/data-heal", schedule: "30 2 * * *", label: "Daily 02:30" },
  { name: "Error log prune", path: "/api/cron/error-log-prune", schedule: "0 3 * * 0", label: "Weekly Sunday 03:00" },
] as const;

export async function platformTableExists(name: string) {
  return tableExists(name);
}

export async function getPlatformHealthSummary() {
  const commercialTables = await Promise.all([
    platformTableExists("SystemAuditEvent"),
    platformTableExists("OrgFeatureEntitlement"),
    platformTableExists("OrgUsageSnapshot"),
    platformTableExists("InvoiceLine"),
  ]);

  const cronSecretReady = Boolean(process.env.CRON_SECRET && process.env.CRON_SECRET.length >= 32);
  const commercialTablesReady = commercialTables.every(Boolean);

  return {
    cronSecretReady,
    commercialTablesReady,
    cronEndpoints: PLATFORM_CRON_ENDPOINTS,
  };
}

export async function getPlatformHealthChecks() {
  const checks: Record<string, { ok: boolean; detail?: unknown }> = {};
  const run = async (name: string, fn: () => Promise<{ ok?: boolean; detail?: unknown }>) => {
    try {
      const result = await fn();
      checks[name] = { ok: result.ok ?? true, detail: result.detail };
    } catch (error) {
      checks[name] = { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  };

  const summary = await getPlatformHealthSummary();

  await run("database", async () => {
    const rows = await prisma.$queryRaw<Array<{ ok: number }>>`SELECT 1 as ok`;
    const connected = rows[0]?.ok === 1;
    return { ok: connected, detail: { connected } };
  });

  await run("commercialTables", async () => {
    const detail = {
      systemAuditEvent: await platformTableExists("SystemAuditEvent"),
      orgFeatureEntitlement: await platformTableExists("OrgFeatureEntitlement"),
      orgUsageSnapshot: await platformTableExists("OrgUsageSnapshot"),
      invoiceLine: await platformTableExists("InvoiceLine"),
    };
    return { ok: Object.values(detail).every(Boolean), detail };
  });

  await run("cron", async () => ({
    ok: summary.cronSecretReady,
    detail: {
      cronSecretConfigured: summary.cronSecretReady,
      endpoints: summary.cronEndpoints.map(({ path, schedule }) => ({ path, schedule })),
    },
  }));

  // Failed or missing backups show here too, not only in the backup
  // container's log (owner, 2026-12-20).
  await run("backups", async () => {
    const { promises: fs } = await import("node:fs");
    const path = await import("node:path");
    const { backupWarnings, isValidBackupName, parseBackupStatus, resolveBackupDir, BACKUP_STATUS_FILE } = await import("@/lib/backups");
    const dir = resolveBackupDir();
    const names = (await fs.readdir(dir).catch(() => [] as string[])).filter(isValidBackupName);
    let newest: Date | null = null;
    for (const name of names) {
      const stat = await fs.stat(path.join(dir, name)).catch(() => null);
      if (stat && (!newest || stat.mtime > newest)) newest = stat.mtime;
    }
    const status = parseBackupStatus(await fs.readFile(path.join(dir, BACKUP_STATUS_FILE), "utf8").catch(() => null));
    const warnings = backupWarnings({ newest, status, remote: process.env.BACKUP_REMOTE });
    return { ok: warnings.length === 0, detail: { newest: newest?.toISOString() ?? null, warnings } };
  });

  return checks;
}
