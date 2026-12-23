import { describe, expect, it } from "bun:test";

import { SHARED_MESSAGE_TEMPLATES, addMissingSharedTemplates, templateVariables } from "@/lib/notifications/shared-templates";

describe("the shared client message templates", () => {
  it("name the sending business and never Eagle", () => {
    for (const t of SHARED_MESSAGE_TEMPLATES) {
      expect(t.body).toContain("{companyName}");
      expect(`${t.subject ?? ""}${t.body}`).not.toContain("Eagle");
    }
  });

  it("list each placeholder once, sorted", () => {
    expect(templateVariables({ subject: "Job {jobNumber}", body: "Hi {customerName}, {jobNumber}\n{companyName}" })).toEqual([
      "companyName",
      "customerName",
      "jobNumber",
    ]);
  });

  it("adds only the missing ones on staging and changes none", async () => {
    const [first] = SHARED_MESSAGE_TEMPLATES;
    const created: Array<{ key: string; channel: string }> = [];
    const db = {
      communicationTemplate: {
        findFirst: async ({ where }: { where: { key: string; channel: string } }) =>
          where.key === first.key && where.channel === first.channel ? { id: "kept" } : null,
        create: async ({ data }: { data: { key: string; channel: string } }) => {
          created.push(data);
          return data;
        },
      },
    };
    const added = await addMissingSharedTemplates(db as never);
    expect(added).toBe(SHARED_MESSAGE_TEMPLATES.length - 1);
    expect(created.some((c) => c.key === first.key && c.channel === first.channel)).toBe(false);
  });
});
