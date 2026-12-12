import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { leadAssigneeWhere } from "@/lib/leads/assignees";
import { callableNumbers } from "@/lib/phone";

const read = (path: string) => readFileSync(join(import.meta.dir, "..", "..", path), "utf8");

describe("the numbers a lead can be called on", () => {
  test("a Ugandan number in any usual shape becomes one call link", () => {
    expect(callableNumbers("0700311263")).toEqual([{ display: "+256 700 311 263", href: "tel:+256700311263" }]);
    expect(callableNumbers("+256 772 006 344")[0].href).toBe("tel:+256772006344");
  });

  test("a field holding two numbers gives two links", () => {
    expect(callableNumbers("0785343564 or 0785199945").map((n) => n.href)).toEqual([
      "tel:+256785343564",
      "tel:+256785199945",
    ]);
    expect(callableNumbers("+256414533963 / 0758506297")).toHaveLength(2);
  });

  test("something too short or malformed to dial gives none", () => {
    expect(callableNumbers("345")).toEqual([]);
    expect(callableNumbers("45666")).toEqual([]);
    expect(callableNumbers("07865664282")).toEqual([]);
    expect(callableNumbers("")).toEqual([]);
    expect(callableNumbers(null)).toEqual([]);
  });
});

describe("who a lead can be given to", () => {
  test("never an external technician, and only people who work leads", () => {
    const where = leadAssigneeWhere("org_1");
    expect(where.orgId).toBe("org_1");
    expect(where.role).toEqual({ not: "TECHNICIAN_EXTERNAL" });
    expect(JSON.stringify(where.AND)).toContain("can_create_leads");
  });

  test("the list, the lead page and both server checks use that rule", () => {
    expect(read("app/(app)/sales/page.tsx")).toContain("leadAssigneeWhere(user.orgId)");
    expect(read("app/(app)/sales/leads/[id]/page.tsx")).toContain("leadAssigneeWhere(orgId)");
    expect(read("app/(app)/sales/actions.ts").match(/leadAssigneeWhere\(orgId\)/g)?.length).toBe(2);
  });
});

describe("the row menu", () => {
  test("keeps itself open while a field in it is being typed into", () => {
    const menu = read("components/shared/RowActionsMenu.tsx");
    expect(menu).toContain("typingInPanel()");
  });
});
