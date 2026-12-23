import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

/**
 * The New supplier page is a client component, so it cannot check the session
 * itself, and nothing above it checked the role: every signed-in user, an
 * external technician included, was shown the form. Saving was refused by the
 * action, so nothing could be written, but the page should not open for them.
 * The check lives in a layout beside the page and matches the suppliers list.
 */
describe("the New supplier page", () => {
  const layout = "app/(app)/inventory/suppliers/new/layout.tsx";

  it("has a server-side gate of its own", () => {
    expect(existsSync(layout)).toBe(true);
  });

  it("admits the same people as the suppliers list and the save action", () => {
    const src = readFileSync(layout, "utf8");
    const rule = 'if (!pageAdmits("/inventory/suppliers", user)) redirect("/inventory");';
    expect(src).toContain(rule);
    expect(readFileSync("app/(app)/inventory/suppliers/page.tsx", "utf8")).toContain(rule);
  });
});
