import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

import { isStaleDeployError } from "@/components/page-state/stale-deploy";

describe("errors from a page left open across a deploy", () => {
  test("are recognised", () => {
    expect(isStaleDeployError(new Error('Failed to find Server Action "7f3a". This request might be from an older or newer deployment.'))).toBe(true);
    expect(isStaleDeployError(Object.assign(new Error("Loading chunk 1234 failed."), { name: "ChunkLoadError" }))).toBe(true);
    expect(isStaleDeployError(new Error("Loading CSS chunk app/layout failed"))).toBe(true);
  });

  test("real errors are left alone", () => {
    expect(isStaleDeployError(new Error("Quotation not found"))).toBe(false);
    expect(isStaleDeployError(new Error("Unique constraint failed on the fields: (`quoteNumber`)"))).toBe(false);
    expect(isStaleDeployError(null)).toBe(false);
  });

  test("every error screen reloads on one", () => {
    for (const p of ["app/error.tsx", "app/(auth)/error.tsx", "app/(platform)/error.tsx"]) {
      expect(readFileSync(p, "utf8")).toContain("useReloadIfStaleDeploy(error)");
    }
    for (const p of ["app/(app)/error.tsx", "app/(app)/documents/error.tsx", "app/(app)/jobs/[id]/error.tsx", "app/(app)/sales/error.tsx", "app/(app)/pos/error.tsx"]) {
      expect(readFileSync(p, "utf8")).toContain("error={error}");
    }
  });
});
