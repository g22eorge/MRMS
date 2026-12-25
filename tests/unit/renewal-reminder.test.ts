/** A paid plan's administrator is told 7 days and 1 day before it runs out. */
import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

const mails: Array<{ to: string; daysLeft: number; renewsOn: string }> = [];
const realEmail = await import("@/lib/email");
mock.module("@/lib/email", () => ({
  ...realEmail,
  sendRenewalReminder: async (to: string, _org: string, _plan: string, renewsOn: string, daysLeft: number) => { mails.push({ to, daysLeft, renewsOn }); },
  sendTrialExpiryWarning: async () => {},
  sendPaymentFailedAlert: async () => {},
}));
const { runSubscriptionLifecycle } = await import("@/lib/billing/subscription-lifecycle");
const { prisma } = await import("@/lib/prisma");

const DAY = 86_400_000;
const NOW = new Date("2027-03-10T06:00:00Z");
const stamp = Date.now();
const made: string[] = [];
async function org(data: Record<string, unknown>) {
  const id = `org_ren_${stamp}_${made.length}`;
  made.push(id);
  await prisma.organization.create({ data: { id, name: `Ren ${made.length}`, slug: id, plan: "GROWTH", billingStatus: "ACTIVE", ...data } });
  await prisma.user.create({ data: { orgId: id, name: "Admin", email: `${id}@example.test`, role: "ADMIN" } as never });
  return `${id}@example.test`;
}
const sentTo = (email: string) => mails.filter((m) => m.to === email);
const at = (days: number) => new Date(NOW.getTime() + days * DAY);

beforeEach(() => { mails.length = 0; });
afterAll(async () => {
  await prisma.notification.deleteMany({ where: { orgId: { in: made } } }).catch(() => {});
  await prisma.systemAuditEvent.deleteMany({ where: { orgId: { in: made } } });
  await prisma.user.deleteMany({ where: { orgId: { in: made } } });
  await prisma.organization.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

describe("renewal reminders", () => {
  test("go once at 7 days and once at 1 day, and again for the next period", async () => {
    const email = await org({ planRenewsAt: at(7) });
    await runSubscriptionLifecycle(NOW);
    await runSubscriptionLifecycle(NOW);
    expect(sentTo(email)).toEqual([{ to: email, daysLeft: 7, renewsOn: "17 Mar 2027" }]);
    await runSubscriptionLifecycle(at(3));
    expect(sentTo(email)).toHaveLength(1);
    await runSubscriptionLifecycle(at(6));
    expect(sentTo(email).map((m) => m.daysLeft)).toEqual([7, 1]);

    await prisma.organization.updateMany({ where: { id: made.at(-1) }, data: { planRenewsAt: at(38) } });
    await runSubscriptionLifecycle(at(31));
    expect(sentTo(email).map((m) => m.daysLeft)).toEqual([7, 1, 7]);
  });

  test("not to a free, cancelled or switched-off business", async () => {
    const quiet = [
      await org({ plan: "STARTER", planRenewsAt: at(7) }),
      await org({ billingStatus: "CANCELLED", planRenewsAt: at(7) }),
      await org({ isActive: false, planRenewsAt: at(7) }),
    ];
    await runSubscriptionLifecycle(NOW);
    expect(quiet.flatMap(sentTo)).toEqual([]);
  });
});
