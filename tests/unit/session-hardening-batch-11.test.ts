import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { arrivedFromAnotherSite } from "@/lib/request-origin";

describe("signing out by link", () => {
  it("treats only requests that began elsewhere as from another site", () => {
    expect(arrivedFromAnotherSite("cross-site")).toBe(true);
    expect(arrivedFromAnotherSite("same-site")).toBe(true);
    expect(arrivedFromAnotherSite("same-origin")).toBe(false);
    expect(arrivedFromAnotherSite("none")).toBe(false);
    expect(arrivedFromAnotherSite(null)).toBe(false);
  });

  it("asks before signing out when the request began elsewhere, and does not redirect", () => {
    const src = readFileSync("app/api/auth/force-logout/route.ts", "utf8");
    const get = src.slice(src.indexOf("export async function GET"));
    expect(get).toContain('arrivedFromAnotherSite(req.headers.get("sec-fetch-site"))');
    expect(get).toContain('method="post"');
    expect(get.indexOf("arrivedFromAnotherSite")).toBeLessThan(get.indexOf("return POST(req)"));
  });
});

describe("client-portal sessions at rest", () => {
  const src = readFileSync("lib/portal-auth.ts", "utf8");

  it("stores and looks up the digest of the token, never the token", () => {
    expect(src).toContain("data: { token: portalTokenDigest(token), portalUserId, expiresAt }");
    expect(src).toContain("where: { token: portalTokenDigest(token) }");
    expect(src).not.toContain("where: { token }");
    expect(src).not.toContain("data: { token, ");
    expect(src).toContain("token: { not: portalTokenDigest(keepToken) }");
  });

  it("digests the way the migration does, so sessions in progress survive it", () => {
    const sql = readFileSync("prisma/migrations/20261203210000_portal_session_token_digest/migration.sql", "utf8");
    expect(sql).toContain(`encode(sha256(convert_to("token", 'UTF8')), 'hex')`);
    expect(sql).toContain("RAISE EXCEPTION");
    expect(src).toContain('createHash("sha256").update(token, "utf8").digest("hex")');
    expect(createHash("sha256").update("a".repeat(48), "utf8").digest("hex")).toHaveLength(64);
  });

  it("clears expired sessions from a scheduled job", () => {
    expect(readFileSync("app/api/cron/error-log-prune/route.ts", "utf8")).toContain("purgeExpiredPortalSessions()");
  });
});

describe("AI settings that cannot be read", () => {
  it("answer off, not on", () => {
    const src = readFileSync("lib/ai-governance.ts", "utf8");
    const fn = src.slice(src.indexOf("export async function getAiSettings"), src.indexOf("export async function logAiPrompt"));
    const afterCatch = fn.slice(fn.indexOf("} catch {"));
    expect(afterCatch).toContain("aiEnabled: false");
    expect(afterCatch).toContain("allowPromptLogging: false");
    expect(afterCatch).not.toContain("aiEnabled: true");
  });
});
