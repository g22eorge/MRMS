import { expect, test, type Browser } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

import { signInAs } from "./fixtures/sign-in";

/**
 * Limits an administrator sets for one person (ADR-016), as that person meets
 * them: hidden financials, own expenses only, salaries, and no downloads.
 */
test.describe.configure({ mode: "serial" });

const prisma = new PrismaClient();
const stamp = Date.now();
const LIMITS = ["hide_financials", "own_expenses_only", "can_view_salaries", "no_discounts", "no_refunds", "no_exports"];
const ids: Record<string, string> = {};

const limitsOf = async (role: string) =>
  (await prisma.userPermission.findMany({ where: { userId: ids[role], permission: { in: LIMITS } }, select: { permission: true } })).map((row) => row.permission).sort();
const setLimits = async (role: string, limits: string[]) => {
  await prisma.userPermission.deleteMany({ where: { userId: ids[role], permission: { in: LIMITS } } });
  await prisma.userPermission.createMany({ data: limits.map((permission) => ({ userId: ids[role], permission })) });
};
const pageAs = async (browser: Browser, role: string) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAs(page.request, role);
  return page;
};

test.beforeAll(async () => {
  for (const role of ["admin", "manager", "frontdesk", "finance"]) {
    ids[role] = (await prisma.user.findFirstOrThrow({ where: { email: `${role}@eagle.test` }, select: { id: true } })).id;
  }
  const admin = await prisma.user.findFirstOrThrow({ where: { id: ids.admin }, select: { orgId: true } });
  const branch = await prisma.branch.findFirstOrThrow({ where: { orgId: admin.orgId! }, orderBy: { isDefault: "desc" }, select: { id: true } });
  const base = { orgId: admin.orgId!, branchId: branch.id, currency: "UGX", method: "CASH" as const, paidAt: new Date() };
  await prisma.expense.createMany({
    data: [
      { ...base, expenseNumber: `LIM-${stamp}-1`, description: `Office water ${stamp}`, amount: 40000, paidAmount: 40000, category: "OTHER", createdById: ids.admin },
      { ...base, expenseNumber: `LIM-${stamp}-2`, description: `Taxi to client ${stamp}`, amount: 15000, paidAmount: 15000, category: "OTHER", createdById: ids.frontdesk },
      { ...base, expenseNumber: `LIM-${stamp}-3`, description: `December pay ${stamp}`, amount: 777000, paidAmount: 777000, category: "SALARIES", createdById: ids.admin },
    ],
  });
});

test.afterAll(async () => {
  for (const role of ["manager", "frontdesk", "finance"]) if (ids[role]) await setLimits(role, []);
  if (ids.manager) await prisma.user.update({ where: { id: ids.manager }, data: { role: "MANAGER" } });
  await prisma.expense.deleteMany({ where: { expenseNumber: { startsWith: `LIM-${stamp}` } } });
  await prisma.$disconnect();
});

test("an administrator sets limits on a person's page, and saving the role keeps them", async ({ browser }) => {
  const page = await pageAs(browser, "admin");
  await page.goto(`/settings/users?userId=${ids.manager}&tab=access`);
  await page.getByLabel("Financials", { exact: true }).selectOption({ label: "Hidden" });
  await page.getByLabel("Downloading lists and reports").selectOption({ label: "Not allowed" });
  const card = page.locator("form", { has: page.getByLabel("Financials", { exact: true }) });
  await card.getByRole("button", { name: "Update" }).click();
  await expect.poll(() => limitsOf("manager"), { timeout: 20_000 }).toEqual(["hide_financials", "no_exports"]);
  await expect(page.getByLabel("Financials", { exact: true })).toHaveValue("on");
  await page.screenshot({ path: "test-results/limits-card.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/limits-card-phone.png", fullPage: true });

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByLabel("Role", { exact: true }).selectOption({ label: "Operations/Accounts" });
  await page.getByRole("button", { name: "Save role" }).click();
  await page.locator('[role="dialog"], [role="alertdialog"]').getByRole("button", { name: "Save role" }).click();
  const roleOf = async () => (await prisma.user.findUniqueOrThrow({ where: { id: ids.manager }, select: { role: true } })).role;
  await expect.poll(roleOf, { timeout: 20_000 }).toBe("OPS");
  expect(await limitsOf("manager")).toEqual(["hide_financials", "no_exports"]);
  await prisma.user.update({ where: { id: ids.manager }, data: { role: "MANAGER" } });

  await page.goto(`/settings/users?userId=${ids.admin}&tab=access`);
  await expect(page.getByText("Administrators have no limits.")).toBeVisible();
  await page.goto(`/settings/users?userId=${ids.manager}&tab=log`);
  await expect(page.getByText(/Hide financials/).filter({ visible: true }).first()).toBeVisible();
});

test("a manager with financials hidden opens the work and none of the money pages", async ({ browser }) => {
  await setLimits("manager", ["hide_financials", "no_exports"]);
  const page = await pageAs(browser, "manager");
  for (const path of ["/finance", "/finance/reports/pl", "/finance/bank", "/reports", "/payables", "/payout-followups", "/inventory/suppliers", "/inventory/purchase-orders", "/inventory/supplier-bills", "/inventory/prices"]) {
    await page.goto(path);
    // Finance answers with its loading screen first, then sends them on.
    await expect.poll(() => new URL(page.url()).pathname, { message: path }).not.toBe(path);
  }
  for (const path of ["/dashboard", "/jobs", "/documents/invoices", "/inventory", "/inventory/purchase-requests", "/sales", "/warranty"]) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
    expect(new URL(page.url()).pathname, path).toBe(path);
    await expect(page.locator('a[href^="/finance/reports"], a[href^="/reports"], a[href^="/payables"], a[href^="/inventory/suppliers"]')).toHaveCount(0);
  }
  await page.goto("/dashboard");
  await expect(page.getByText("Awaiting Approval", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/UGX|revenue|profit/i)).toHaveCount(0);
  await page.screenshot({ path: "test-results/limits-manager-dashboard.png", fullPage: true });
  for (const url of ["/api/lists/export?type=clients", "/api/lists/export?type=payments", "/api/reports/export?type=invoices", "/api/reports/export?type=expenses", "/api/procurement/export?type=purchase-orders", "/api/finance/statements/export?type=profit-and-loss", "/api/payout-followups/export?section=invoices"]) {
    expect((await page.request.get(url)).status(), url).toBe(403);
  }
});

test("no cost of an item reaches the browser of someone who may not see it", async ({ browser }) => {
  const part = await prisma.part.findFirstOrThrow({ where: { isActive: true, org: { users: { some: { id: ids.manager } } } }, select: { id: true, unitCost: true } });
  await prisma.part.update({ where: { id: part.id }, data: { unitCost: 7654321 } });
  try {
    const page = await pageAs(browser, "manager");
    for (const path of ["/inventory", `/inventory/${part.id}`, `/inventory/${part.id}?edit=1`, "/documents/invoices", "/documents/quotations", "/sales/quotations/new", "/inventory/purchase-requests/new"]) {
      const res = await page.request.get(path);
      expect(res.status(), path).toBe(200);
      expect((await res.text()).replaceAll(",", ""), path).not.toContain("7654321");
    }
    const admin = await pageAs(browser, "admin");
    expect((await (await admin.request.get(`/inventory/${part.id}`)).text()).replaceAll(",", "")).toContain("7654321");
  } finally {
    await prisma.part.update({ where: { id: part.id }, data: { unitCost: part.unitCost } });
  }
});

test("front desk given expenses sees only their own, and no totals", async ({ browser }) => {
  await setLimits("frontdesk", ["own_expenses_only"]);
  const page = await pageAs(browser, "frontdesk");
  await page.goto("/finance/expenses");
  expect(new URL(page.url()).pathname).toBe("/finance/expenses");
  const html = await page.content();
  expect(html).toContain(`Taxi to client ${stamp}`);
  expect(html).not.toContain(`Office water ${stamp}`);
  expect(html).not.toContain(`December pay ${stamp}`);
  await expect(page.getByRole("button", { name: "Record expense", exact: true }).first()).toBeVisible();
  await page.screenshot({ path: "test-results/limits-own-expenses.png", fullPage: true });
  await page.goto("/finance");
  await expect.poll(() => new URL(page.url()).pathname).not.toBe("/finance");
});

test("finance sees a salary only once an administrator gives it", async ({ browser }) => {
  await setLimits("finance", []);
  const page = await pageAs(browser, "finance");
  await page.goto(`/finance/expenses?q=${stamp}`);
  expect(await page.content()).toContain(`Office water ${stamp}`);
  expect(await page.content()).not.toContain(`December pay ${stamp}`);
  await setLimits("finance", ["can_view_salaries"]);
  await page.goto(`/finance/expenses?q=${stamp}`);
  expect(await page.content()).toContain(`December pay ${stamp}`);
});

test("a manager kept to their own expenses finds no totals of the business elsewhere", async ({ browser }) => {
  await setLimits("manager", ["own_expenses_only"]);
  const page = await pageAs(browser, "manager");
  await page.goto("/finance/expenses");
  expect(new URL(page.url()).pathname).toBe("/finance/expenses");
  expect(await page.content()).not.toContain(`Office water ${stamp}`);
  for (const path of ["/finance", "/finance/reports/pl", "/finance/bank", "/finance/journal", "/finance/recurring-expenses", "/reports", "/ai-insights"]) {
    await page.goto(path);
    await expect.poll(() => new URL(page.url()).pathname, { message: path }).not.toBe(path);
  }
});

test("a job's bill cannot be lowered, written off or shown with its cost by someone limited", async ({ browser }) => {
  await setLimits("manager", ["hide_financials", "no_discounts", "no_refunds"]);
  const admin = await prisma.user.findFirstOrThrow({ where: { id: ids.admin }, select: { orgId: true } });
  const branch = await prisma.branch.findFirstOrThrow({ where: { orgId: admin.orgId! }, orderBy: { isDefault: "desc" }, select: { id: true } });
  const client = await prisma.client.findFirstOrThrow({ where: { orgId: admin.orgId! }, select: { id: true } });
  const job = await prisma.job.create({
    data: {
      orgId: admin.orgId!, branchId: branch.id, jobNumber: `LIM-JOB-${stamp}`, clientId: client.id, createdById: ids.admin,
      deviceType: "WINDOWS_PC", brand: "HP", model: "", issueDescription: "x", status: "IN_EXTERNAL_REPAIR", clientBill: 90000, externalTechFee: 31234,
      oneTimeExternalAssignment: { create: { technicianName: "Outside Tech", phone: "0700000001", assignedAt: new Date(), agreedRepairCost: 31234, expectedPartsCost: 41235 } },
    },
  });
  try {
    const page = await pageAs(browser, "manager");
    await page.goto(`/jobs/${job.id}?tab=financials`);
    const html = (await page.content()).replaceAll(",", "");
    expect(html).toContain("90000");
    expect(html).not.toContain("31234");
    expect(html).not.toContain("41235");
    await expect(page.locator('option[value="ADJUSTMENT"], option[value="REFUND"]')).toHaveCount(0);
    const bill = page.locator("#f-clientBill");
    await bill.fill("80000");
    await bill.press("Enter");
    await expect(page.getByText("You are not allowed to lower a price.").first()).toBeVisible();
    expect((await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).clientBill?.toString()).toBe("90000");
    await bill.fill("95000");
    await bill.press("Enter");
    await expect.poll(async () => (await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).clientBill?.toString(), { timeout: 20_000 }).toBe("95000");
    const statement = await page.request.get(`/api/clients/${client.id}/statement`);
    expect(statement.status()).toBe(403);
  } finally {
    await prisma.job.delete({ where: { id: job.id } });
  }
});
