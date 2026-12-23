import { expect, test, type Browser, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

import { signInAs } from "./fixtures/sign-in";

/** Salaries (ADR-017): adding a person, an advance, paying the month, the payslip, and undoing it. */
test.describe.configure({ mode: "serial" });

const prisma = new PrismaClient();
const name = `Cleaner ${Date.now()}`;
const ids: Record<string, string> = {};
let orgId = "";

const pageAs = async (browser: Browser, role: string) => {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page.request, role);
  return page;
};
const row = (page: Page) => page.getByRole("row").filter({ hasText: name });
/** On the month's page the paid list is cards until the screen is very wide. */
const shown = (page: Page, text: string) => page.getByText(text).filter({ visible: true }).first();
const confirm = (page: Page, button: string) =>
  page.locator('[role="dialog"], [role="alertdialog"]').getByRole("button", { name: button }).click();
const slip = () => prisma.payslip.findFirst({ where: { orgId, name, undoneAt: null } });

test.beforeAll(async () => {
  for (const role of ["admin", "finance", "manager"]) {
    const user = await prisma.user.findFirstOrThrow({ where: { email: `${role}@eagle.test` }, select: { id: true, orgId: true } });
    ids[role] = user.id;
    orgId = user.orgId!;
  }
  await prisma.organization.update({ where: { id: orgId }, data: { baseCurrency: "UGX" } });
});

test.afterAll(async () => {
  await prisma.userPermission.deleteMany({ where: { userId: ids.finance, permission: "can_view_salaries" } });
  await prisma.$disconnect();
});

test("an administrator adds a person, gives an advance and pays the month", async ({ browser }) => {
  const page = await pageAs(browser, "admin");
  await page.goto("/finance/salaries?add=1");
  await page.getByLabel(/^Who/).selectOption({ label: "Someone without a sign-in" });
  await page.getByLabel(/^Name/).fill(name);
  await page.getByLabel(/^Monthly pay/).fill("1000000");
  await page.getByLabel("Take off PAYE").check();
  await page.getByLabel(/^NSSF: 5%/).check();
  await page.screenshot({ path: "test-results/salaries-add.png", fullPage: true });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(row(page)).toBeVisible({ timeout: 20_000 });

  const person = await prisma.staffPay.findFirstOrThrow({ where: { orgId, name } });
  await page.goto(`/finance/salaries?advance=${person.id}`);
  await page.getByLabel(/^Amount/).fill("100000");
  await page.getByRole("button", { name: "Save advance" }).click();
  await expect(row(page)).toContainText("100,000", { timeout: 20_000 });
  await page.screenshot({ path: "test-results/salaries-list.png", fullPage: true });

  await page.locator("a", { hasText: "Pay salaries" }).filter({ visible: true }).first().click();
  const block = page.getByRole("group", { name });
  // 1,000,000 less PAYE 188,250, NSSF 50,000 and the advance.
  await expect(block).toContainText("661,750", { timeout: 20_000 });
  await block.getByLabel("Advance to take off").fill("200000");
  await expect(block.getByRole("alert")).toBeVisible();
  await block.getByLabel("Advance to take off").fill("100000");
  await page.screenshot({ path: "test-results/salaries-pay.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/salaries-pay-phone.png", fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("button", { name: /^Record .* paid$/ }).click();
  await confirm(page, "Record as paid");
  await expect.poll(async () => Number((await slip())?.netPay), { timeout: 20_000 }).toBe(661_750);
  await expect(page.getByRole("button", { name: `Actions for ${name}` }).filter({ visible: true })).toBeVisible({ timeout: 20_000 });
  await expect(shown(page, "661,750")).toBeVisible();
  await page.screenshot({ path: "test-results/salaries-paid.png", fullPage: true });
});

test("the payslip opens as a PDF, and Expenses sends its rows back to Salaries", async ({ browser }) => {
  const page = await pageAs(browser, "admin");
  const paid = (await slip())!;
  const pdf = await page.request.get(`/api/payslips/${paid.month}?slip=${paid.id}`);
  expect([pdf.status(), pdf.headers()["content-type"]]).toEqual([200, "application/pdf"]);
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  expect((await page.request.get(`/api/payslips/${paid.month}?slip=nobody`)).status()).toBe(404);

  await page.goto("/finance/expenses?category=SALARIES");
  const link = page.getByRole("link", { name: new RegExp(`Salary, .*${name}`) }).filter({ visible: true }).first();
  await expect(link).toHaveAttribute("href", `/finance/salaries/${paid.month}`);
  // The edit box does not open for one, even by its address.
  await page.goto(`/finance/expenses?edit=${paid.expenseId}`);
  await expect(page.getByRole("dialog", { name: /^Edit / })).toHaveCount(0);
});

test("finance sees none of it until given salaries, and then only looks", async ({ browser }) => {
  const page = await pageAs(browser, "finance");
  const month = (await slip())!.month;
  for (const path of ["/finance/salaries", `/finance/salaries/${month}`]) {
    await page.goto(path);
    await expect.poll(() => new URL(page.url()).pathname, { message: path }).not.toBe(path);
  }
  expect((await page.request.get(`/api/payslips/${month}`)).status()).toBe(403);

  // Nor a salary typed into Expenses by hand, even by its address.
  const main = await prisma.branch.findFirstOrThrow({ where: { orgId }, orderBy: { isDefault: "desc" }, select: { id: true } });
  const typed = await prisma.expense.create({
    data: { orgId, branchId: main.id, expenseNumber: `PAY-${Date.now()}`, description: `Pay by hand ${name}`, amount: 1000, category: "SALARIES", currency: "UGX", createdById: ids.admin },
  });
  await page.goto(`/finance/expenses?edit=${typed.id}`);
  await expect(page.getByRole("button", { name: "Record expense" }).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("dialog", { name: /^Edit / })).toHaveCount(0);

  await prisma.userPermission.create({ data: { userId: ids.finance, permission: "can_view_salaries" } });
  await page.goto(`/finance/salaries/${month}`);
  await expect(shown(page, name)).toBeVisible({ timeout: 20_000 });
  await page.goto(`/finance/expenses?edit=${typed.id}`);
  await expect(page.getByRole("dialog", { name: /^Edit / })).toBeVisible({ timeout: 20_000 });
  await prisma.expense.delete({ where: { id: typed.id } });
  await page.goto("/finance/salaries?add=1");
  await expect(row(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Add person")).toHaveCount(0);
  expect((await page.request.get(`/api/payslips/${month}`)).status()).toBe(200);
});

test("undoing the pay takes it out of the expenses and lets them be paid again", async ({ browser }) => {
  const page = await pageAs(browser, "admin");
  const paid = (await slip())!;
  await page.goto(`/finance/salaries/${paid.month}`);
  await page.getByRole("button", { name: `Actions for ${name}` }).filter({ visible: true }).click();
  await page.getByLabel("Why undo it").filter({ visible: true }).fill("Wrong month");
  await page.getByRole("button", { name: "Undo pay" }).filter({ visible: true }).click();
  await confirm(page, "Undo pay");
  await expect.poll(slip, { timeout: 20_000 }).toBeNull();
  const expense = await prisma.expense.findUniqueOrThrow({ where: { id: paid.expenseId! } });
  expect(expense.voidedAt).not.toBeNull();
  await expect(page.getByRole("group", { name })).toBeVisible({ timeout: 20_000 });
});
