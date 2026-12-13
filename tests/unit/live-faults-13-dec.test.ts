import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { NotificationType, OrgModule, Role } from "@prisma/client";

import { isClaudeModel, modelId, supportsEffort } from "@/lib/ai/model-name";
import { HREF_MODULE } from "@/lib/nav/href-module";
import { canFollow } from "@/lib/nav/page-guards";
import { notificationHref } from "@/lib/notifications/link";
import { oneLineSubject } from "@/lib/notifications/subject";

describe("the AI model's name", () => {
  test("the name people read becomes the name the service answers to", () => {
    expect(modelId("Claude Haiku 5.5")).toBe("claude-haiku-5-5");
    expect(modelId(" claude-sonnet-5-5 ")).toBe("claude-sonnet-5-5");
    expect(modelId("claude-haiku-4-5-20251001")).toBe("claude-haiku-4-5-20251001");
    expect(modelId("")).toBe("");
  });

  test("a name that is no Claude model is refused when saving", () => {
    expect(isClaudeModel(modelId("Claude Sonnet 5.5"))).toBe(true);
    expect(isClaudeModel("gpt-5")).toBe(false);
    expect(isClaudeModel("claude")).toBe(false);
  });

  test("effort is sent only to models that take it", () => {
    expect(supportsEffort("claude-haiku-5-5")).toBe(true);
    expect(supportsEffort("claude-sonnet-5-5")).toBe(true);
    expect(supportsEffort("claude-haiku-4-5")).toBe(false);
    expect(supportsEffort("claude-sonnet-4-5")).toBe(false);
    expect(supportsEffort("claude-opus-4-1")).toBe(false);
    expect(supportsEffort("claude-opus-4-5")).toBe(true);
  });
});

const every = new Set<string>(Object.values(OrgModule));
const without = (...off: string[]) => new Set([...every].filter((m) => !off.includes(m)));
const person = (role: Role, more: object = {}) => ({ id: "me", role, permissions: [], ...more });
const job = { id: "job1", assignedToId: "me", branchId: "b1" };
const about = (type: NotificationType, message = "") => ({ type, message, job: null });

describe("pressing a notification", () => {
  test("every kind goes somewhere for an administrator", () => {
    // These are always about a job, or a conversation on one.
    const aboutAJob = ["STATUS_CHANGE", "APPROVAL_NEEDED", "JOB_ASSIGNED", "ESTIMATE_SUBMITTED", "TIMELINE_UPDATED", "DELAY_NOTE_ADDED", "PORTAL_MESSAGE"];
    for (const type of Object.values(NotificationType)) {
      const n = { type, message: "", job: aboutAJob.includes(type) ? job : null };
      expect([type, notificationHref(n, person("ADMIN"), every)]).toEqual([type, expect.stringMatching(/^\//)]);
    }
  });

  test("the page behind it lets that person in, whatever their role and modules", () => {
    for (const role of Object.values(Role)) {
      for (const off of Object.values(OrgModule)) {
        for (const type of Object.values(NotificationType)) {
          const href = notificationHref(about(type), person(role), without(off));
          if (!href) continue;
          const path = href.split("?")[0];
          expect([role, type, path, HREF_MODULE[path] === off]).toEqual([role, type, path, false]);
          expect([role, type, path, canFollow(path, person(role))]).toEqual([role, type, path, true]);
        }
      }
    }
    expect(notificationHref(about("BILLING"), person("OPS"), every)).toBeNull();
    expect(notificationHref(about("QUOTATION_ACCEPTED"), person("ADMIN"), without("INVOICING"))).toBe("/sales?tab=quotations");
  });

  test("a job opens only for someone its page lets in", () => {
    const to = (who: object, theJob = job, modules = every) =>
      notificationHref({ type: "JOB_ASSIGNED", message: "", job: theJob }, who as ReturnType<typeof person>, modules);
    expect(to(person("TECHNICIAN_EXTERNAL"))).toBe("/jobs/job1");
    expect(to(person("TECHNICIAN_EXTERNAL"), { ...job, assignedToId: "other" })).toBeNull();
    expect(to(person("TECHNICIAN_INTERNAL"), { ...job, assignedToId: "other" })).toBeNull();
    expect(to(person("ADMIN"), { ...job, assignedToId: "other" })).toBe("/jobs/job1");
    expect(to(person("ADMIN"), job, without("JOBS"))).toBeNull();
  });

  test("a WhatsApp reply opens on the messages, for those who can read them there", () => {
    const reply = { type: "PORTAL_MESSAGE" as const, title: "WhatsApp reply from Amina", message: "Is it ready?", job };
    expect(notificationHref(reply, person("FRONT_DESK"), every)).toBe("/jobs/job1?tab=messages");
    expect(notificationHref(reply, person("MANAGER"), every)).toBe("/jobs/job1");
  });

  test("a stock alert opens its item, whatever brackets are in the name", () => {
    const part = "cmx0fenlf007in101jhkv52hb";
    expect(notificationHref(about("STOCK_LOW", `Screen [OLED] [${part}] is low`), person("ADMIN"), every)).toBe(`/inventory/${part}`);
    expect(notificationHref(about("STOCK_LOW", "Screen [A12] (out of stock)"), person("ADMIN"), every)).toBe("/inventory");
  });
});

test("an outside technician is not sent a client's WhatsApp reply", () => {
  const source = readFileSync("app/api/webhooks/whatsapp/route.ts", "utf8");
  expect(source).toContain('role: { not: "TECHNICIAN_EXTERNAL" }');
  expect(source).not.toContain("[job.assignedToId]");
});

test("an email subject is one line when it leaves", () => {
  expect(oneLineSubject(" Receipt\nfor\r\n Acme ")).toBe("Receipt for Acme");
  expect(readFileSync("lib/notifications/email.ts", "utf8")).toContain("subject: oneLineSubject(");
  expect(readFileSync("lib/email.ts", "utf8")).toContain("subject: oneLineSubject(");
});
