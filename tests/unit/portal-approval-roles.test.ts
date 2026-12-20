/**
 * Only a customer company's admin or IT officer may approve work in the
 * portal (owner, 2026-12-20); a member was able to before.
 */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { portalUserMayApprove } from "@/lib/portal/approval-roles";

test("admins and IT officers approve, members do not", () => {
  expect(portalUserMayApprove("ORG_ADMIN")).toBe(true);
  expect(portalUserMayApprove("IT_OFFICER")).toBe(true);
  expect(portalUserMayApprove("MEMBER")).toBe(false);
  expect(portalUserMayApprove("")).toBe(false);
  expect(portalUserMayApprove(null)).toBe(false);
});

test("both approval actions check the role before changing anything", () => {
  const src = readFileSync("app/(portal)/portal/repairs/[id]/actions.ts", "utf8");
  for (const fn of ["approveRepairAction", "approveQuotationAction"]) {
    const body = src.slice(src.indexOf(`export async function ${fn}`));
    const check = body.indexOf("portalUserMayApprove(portalUser.role)");
    expect(check).toBeGreaterThan(-1);
    const firstWrite = Math.min(...["approveRepairFromPortal(", "prisma.$transaction("].map((w) => body.indexOf(w)).filter((i) => i > -1));
    expect(check).toBeLessThan(firstWrite);
  }
});
