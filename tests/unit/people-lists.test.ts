import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { planClientTidy, planSupplierTidy, tidyClientNames, tidySupplierNames } from "@/lib/names/tidy";

const read = (path: string) => readFileSync(join(import.meta.dir, "..", "..", path), "utf8");

describe("client names, tidied like lead names", () => {
  test("a client typed in capitals is written properly, initials kept", () => {
    expect(tidyClientNames({ fullName: "JOHN OKELLO", organization: "UNDP UGANDA" })).toEqual({
      fullName: "John Okello",
      organization: "UNDP Uganda",
    });
  });

  test("a business whose name repeats the company stays a business", () => {
    expect(tidyClientNames({ fullName: "gadgets plus ltd", organization: "GADGETS PLUS LTD" })).toEqual({
      fullName: "Gadgets Plus Ltd",
      organization: "Gadgets Plus Ltd",
    });
    expect(planClientTidy([{ id: "g", fullName: "Gadgets Plus Ltd", organization: "Gadgets Plus Ltd" }])).toEqual([]);
  });

  test("only clients whose names change are offered", () => {
    const plan = planClientTidy([
      { id: "a", fullName: "Sarah Nakato", organization: null },
      { id: "b", fullName: "sarah nakato", organization: null },
    ]);
    expect(plan).toEqual([{ id: "b", before: ["sarah nakato", null], after: ["Sarah Nakato", null] }]);
  });
});

describe("supplier names", () => {
  test("the business and the contact person are each tidied their own way", () => {
    expect(tidySupplierNames({ name: "kampala computer world ltd", contactName: "PETER MUWANGA" })).toEqual({
      name: "Kampala Computer World Ltd",
      contactName: "Peter Muwanga",
    });
  });

  test("a blank contact stays empty", () => {
    expect(tidySupplierNames({ name: "Dell", contactName: "  " }).contactName).toBeNull();
  });

  test("only suppliers whose names change are offered", () => {
    expect(planSupplierTidy([{ id: "s", name: "Dell", contactName: null }])).toEqual([]);
  });
});

describe("every place a client or supplier is saved tidies the names", () => {
  const clientPaths = [
    "app/(app)/clients/page.tsx",
    "app/(app)/clients/[id]/page.tsx",
    "app/(app)/jobs/new/actions.ts",
    "app/(app)/settings/data/actions.ts",
    "app/(app)/sales/actions.ts",
    "app/(app)/documents/invoices/page.tsx",
    "lib/sales/quotation-service.ts",
    "lib/sales/quotation-acceptance.ts",
  ];
  for (const path of clientPaths) {
    test(path, () => expect(read(path)).toContain("tidyClientNames("));
  }
  test("a client from a repair request", () => expect(read("lib/repair-requests/convert.ts")).toContain("tidyPersonName("));
  test("suppliers", () => {
    expect(read("app/(app)/inventory/suppliers/actions.ts").match(/tidySupplierNames\(/g)?.length).toBe(2);
    expect(read("app/(app)/inventory/purchase-orders/actions.ts")).toContain("tidySupplierNames(");
  });
});

describe("the people lists call and reach people the way leads do", () => {
  const lists = [
    "app/(app)/sales/page.tsx",
    "app/(app)/clients/page.tsx",
    "components/jobs/JobTable.tsx",
    "app/(app)/inventory/suppliers/page.tsx",
    "app/(app)/complaints/page.tsx",
    "app/(app)/settings/users/page.tsx",
  ];
  for (const path of lists) {
    test(path, () => {
      const source = read(path);
      expect(source).toContain("<PhoneLinks phone=");
      expect(source).toContain("<ContactMenuItems");
    });
  }

  test("an external technician gets no call links or client contact in the jobs menu", () => {
    const table = read("components/jobs/JobTable.tsx");
    expect(table).toContain("canSeeClient ? <ContactMenuItems");
    expect(table).toContain("canSeeClient && job.clientPhone ?");
  });

  test("clients and suppliers offer the tidy-names preview", () => {
    expect(read("app/(app)/clients/page.tsx")).toContain("<NameTidySection");
    expect(read("app/(app)/inventory/suppliers/page.tsx")).toContain("<NameTidySection");
  });
});

describe("the document lists call and reach the customer the same way", () => {
  const lists = ["invoices", "quotations", "receipts", "delivery-notes", "credit-notes", "refunds", "job-cards"];
  for (const name of lists) {
    test(name, () => {
      const source = read(`app/(app)/documents/${name}/page.tsx`);
      expect(source).toContain("<PhoneLinks phone=");
      expect(source).toContain("<ContactMenuItems");
    });
  }

  test("job cards keep their own WhatsApp message, not a second plain one", () => {
    expect(read("app/(app)/documents/job-cards/page.tsx")).toContain("whatsapp={false}");
  });
});

describe("the sales and POS lists call and reach the customer the same way", () => {
  for (const path of ["app/(app)/pos/page.tsx", "app/(app)/sales/page.tsx", "app/(app)/sales/campaigns/page.tsx"]) {
    test(path, () => {
      const source = read(path);
      expect(source).toContain("<PhoneLinks phone=");
      expect(source).toContain("<ContactMenuItems");
    });
  }

  test("a quotation for a lead calls the lead", () => {
    expect(read("app/(app)/sales/page.tsx")).toContain("q.client?.phone ?? q.lead?.phone");
  });
});

describe("a target once set can be changed or removed", () => {
  test("each target row has the menu, for those who can set targets", () => {
    const page = read("app/(app)/targets/page.tsx");
    expect(page).toContain("actions={canSet ? rowActions : undefined}");
    expect(page).toContain("{canSet ? <div className=\"shrink-0\">{rowActions(t)}</div> : null}");
  });

  test("changing one checks the same rights as setting and removing", () => {
    const actions = read("app/(app)/targets/actions.ts");
    const change = actions.slice(actions.indexOf("export async function changeTarget"));
    expect(change).toContain("can.setTargets(user)");
    expect(change).toContain("canChangeTarget(orgId, user, targetId)");
    expect(change).toContain("where: { id: targetId, orgId }");
  });

  test("removing asks first", () => {
    const menu = read("app/(app)/targets/TargetRowActions.tsx");
    expect(menu).toContain("await ask(");
    expect(menu.indexOf("await ask(")).toBeLessThan(menu.indexOf("deleteTarget(id)"));
  });
});
