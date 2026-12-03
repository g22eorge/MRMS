import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { transitionSubscription } from "@/lib/billing/subscription";
import { getOrgAccess } from "@/lib/billing-access";
import { prisma } from "@/lib/prisma";

const stamp = Date.now();
const made: string[] = [];
const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2027-03-10T09:00:00Z");

async function org(data: Record<string, unknown> = {}) {
  const id = `org_sub_${stamp}_${made.length}`;
  made.push(id);
  await prisma.organization.create({ data: { id, name: `Sub ${made.length}`, slug: id, ...data } });
  return id;
}
const read = (id: string) =>
  prisma.organization.findUniqueOrThrow({
    where: { id },
    select: { plan: true, billingStatus: true, trialEndsAt: true, planRenewsAt: true, planCancelledAt: true },
  });
const events = (id: string) => prisma.systemAuditEvent.findMany({ where: { orgId: id }, orderBy: { createdAt: "asc" } });

afterAll(async () => {
  await prisma.systemAuditEvent.deleteMany({ where: { orgId: { in: made } } });
  await prisma.organization.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

describe("a status set by hand agrees with the dates beside it", () => {
  test("marking an organisation active whose renewal date has passed gives it a month, so the nightly check does not undo it", async () => {
    const id = await org({ plan: "GROWTH", billingStatus: "PAST_DUE", planRenewsAt: new Date(now.getTime() - 20 * DAY) });

    const result = await transitionSubscription(id, { type: "STATUS_SET", status: "ACTIVE" }, { now, actorUserId: null });

    expect(result.status).toBe("APPLIED");
    const after = await read(id);
    expect(after.billingStatus).toBe("ACTIVE");
    expect(after.planRenewsAt!.getTime()).toBeGreaterThan(now.getTime() + 27 * DAY);
    // The nightly check has nothing to flip.
    expect((await transitionSubscription(id, { type: "RENEWAL_LAPSED" }, { now })).status).toBe("REFUSED");
  });

  test("marking an organisation active leaves a renewal date still ahead, and no date at all, as they are", async () => {
    const ahead = new Date(now.getTime() + 12 * DAY);
    const a = await org({ plan: "GROWTH", billingStatus: "CANCELLED", planRenewsAt: ahead, planCancelledAt: now });
    const b = await org({ plan: "ENTERPRISE", billingStatus: "TRIALING" });

    await transitionSubscription(a, { type: "STATUS_SET", status: "ACTIVE" }, { now });
    await transitionSubscription(b, { type: "STATUS_SET", status: "ACTIVE" }, { now });

    expect((await read(a)).planRenewsAt).toEqual(ahead);
    expect((await read(a)).planCancelledAt).toBeNull();
    expect((await read(b)).planRenewsAt).toBeNull();
  });

  test("a paid plan cannot be put on trial by hand without an end date", async () => {
    const paid = await org({ plan: "GROWTH", billingStatus: "ACTIVE" });
    const dated = await org({ plan: "GROWTH", billingStatus: "ACTIVE", trialEndsAt: new Date(now.getTime() + 5 * DAY) });
    const free = await org({ plan: "STARTER", billingStatus: "ACTIVE" });

    const refused = await transitionSubscription(paid, { type: "STATUS_SET", status: "TRIALING" }, { now });
    expect(refused.status).toBe("REFUSED");
    expect((await read(paid)).billingStatus).toBe("ACTIVE");
    expect((await transitionSubscription(dated, { type: "STATUS_SET", status: "TRIALING" }, { now })).status).toBe("APPLIED");
    expect((await transitionSubscription(free, { type: "STATUS_SET", status: "TRIALING" }, { now })).status).toBe("APPLIED");
  });

  test("cancelling by hand dates the cancellation", async () => {
    const id = await org({ plan: "GROWTH", billingStatus: "ACTIVE", planRenewsAt: new Date(now.getTime() + 5 * DAY) });
    await transitionSubscription(id, { type: "STATUS_SET", status: "CANCELLED" }, { now });
    expect((await read(id)).planCancelledAt).toEqual(now);
  });
});

describe("trials", () => {
  test("a paying organisation's trial cannot be extended, which would make its paid month read-only when the trial ran out", async () => {
    const renews = new Date(now.getTime() + 20 * DAY);
    const id = await org({ plan: "GROWTH", billingStatus: "ACTIVE", planRenewsAt: renews });

    const result = await transitionSubscription(id, { type: "TRIAL_EXTENDED", days: 7 }, { now });

    expect(result.status).toBe("REFUSED");
    expect(await read(id)).toMatchObject({ billingStatus: "ACTIVE", trialEndsAt: null });
  });

  test("extending adds days to a trial still running, and counts from today for one that has ended", async () => {
    const running = await org({ billingStatus: "TRIALING", trialEndsAt: new Date(now.getTime() + 3 * DAY) });
    const ended = await org({ billingStatus: "TRIALING", trialEndsAt: new Date(now.getTime() - 9 * DAY) });

    await transitionSubscription(running, { type: "TRIAL_EXTENDED", days: 7 }, { now });
    await transitionSubscription(ended, { type: "TRIAL_EXTENDED", days: 7 }, { now });

    expect((await read(running)).trialEndsAt).toEqual(new Date(now.getTime() + 10 * DAY));
    expect((await read(ended)).trialEndsAt).toEqual(new Date(now.getTime() + 7 * DAY));
  });

  test("the organisation's own trial of a paid plan is only for one still on the free plan", async () => {
    const free = await org({ plan: "STARTER", billingStatus: "TRIALING", trialEndsAt: new Date(now.getTime() - DAY) });
    const paid = await org({ plan: "PREMIUM", billingStatus: "ACTIVE" });

    expect((await transitionSubscription(free, { type: "TRIAL_STARTED", plan: "GROWTH", days: 14 }, { now })).status).toBe("APPLIED");
    expect((await transitionSubscription(paid, { type: "TRIAL_STARTED", plan: "GROWTH", days: 14 }, { now })).status).toBe("REFUSED");

    expect(await read(free)).toMatchObject({ plan: "GROWTH", billingStatus: "TRIALING", trialEndsAt: new Date(now.getTime() + 14 * DAY) });
    expect((await read(paid)).plan).toBe("PREMIUM");
  });
});

describe("payments and the nightly check", () => {
  test("a payment extends from the renewal date when it is ahead, from today when it is not, and clears a cancellation", async () => {
    const ahead = new Date("2027-03-25T00:00:00Z");
    const early = await org({ plan: "GROWTH", billingStatus: "ACTIVE", planRenewsAt: ahead });
    const late = await org({ plan: "GROWTH", billingStatus: "CANCELLED", planRenewsAt: new Date("2027-01-01T00:00:00Z"), planCancelledAt: new Date("2026-12-20T00:00:00Z") });

    await transitionSubscription(early, { type: "PAYMENT_APPLIED", plan: "GROWTH", orderTrackingId: "t-early" }, { now });
    await transitionSubscription(late, { type: "PAYMENT_APPLIED", plan: "PREMIUM", orderTrackingId: "t-late" }, { now });

    expect((await read(early)).planRenewsAt).toEqual(new Date("2027-04-25T00:00:00Z"));
    expect(await read(late)).toMatchObject({ plan: "PREMIUM", billingStatus: "ACTIVE", planCancelledAt: null, planRenewsAt: new Date("2027-04-10T09:00:00Z") });
  });

  test("a lapse marks an active organisation past its date overdue, and nothing else", async () => {
    const lapsed = await org({ plan: "GROWTH", billingStatus: "ACTIVE", planRenewsAt: new Date(now.getTime() - DAY) });
    const current = await org({ plan: "GROWTH", billingStatus: "ACTIVE", planRenewsAt: new Date(now.getTime() + DAY) });

    expect((await transitionSubscription(lapsed, { type: "RENEWAL_LAPSED" }, { now })).status).toBe("APPLIED");
    expect((await transitionSubscription(current, { type: "RENEWAL_LAPSED" }, { now })).status).toBe("REFUSED");

    expect((await read(lapsed)).billingStatus).toBe("PAST_DUE");
    expect((await read(current)).billingStatus).toBe("ACTIVE");
    // Overdue keeps full use through the grace period.
    expect(getOrgAccess({ ...(await read(lapsed)), isActive: true }).isSuspended).toBe(false);
  });
});

describe("every change is recorded with what it was and what it became", () => {
  test("an applied change writes one event; a refused one writes none", async () => {
    const id = await org({ plan: "STANDARD", billingStatus: "ACTIVE", planRenewsAt: new Date(now.getTime() + DAY) });

    await transitionSubscription(id, { type: "CANCELLED" }, { now, actorUserId: null });
    await transitionSubscription(id, { type: "CANCELLED" }, { now });

    const written = await events(id);
    expect(written).toHaveLength(1);
    expect(written[0].action).toBe("SUBSCRIPTION_CANCELLED");
    expect(JSON.parse(written[0].beforeJson!).billingStatus).toBe("ACTIVE");
    expect(JSON.parse(written[0].afterJson!).billingStatus).toBe("CANCELLED");
  });

  test("an organisation that does not exist is reported, not created", async () => {
    expect((await transitionSubscription(`missing_${stamp}`, { type: "CANCELLED" }, { now })).status).toBe("NOT_FOUND");
  });
});

describe("one writer", () => {
  test("nothing outside the subscription module writes an organisation's billing fields", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) { walk(path); continue; }
        if (!/\.(ts|tsx)$/.test(name) || path === "lib/billing/subscription.ts") continue;
        const src = readFileSync(path, "utf8");
        const writes = src.match(/organization\s*\.\s*(update|updateMany|upsert|create)\(\{[\s\S]{0,400}?\}\)/g) ?? [];
        if (writes.some((w) => /\b(billingStatus|planRenewsAt|trialEndsAt|planCancelledAt)\b\s*[:,}]/.test(w.slice(w.indexOf("data"))))) offenders.push(path);
      }
    };
    walk("app");
    walk("lib");
    expect(offenders).toEqual([]);
  });
});
