import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

import { signInAs } from "./fixtures/sign-in";

/**
 * Finance > Set up: a business picks the month its stock books start
 * (ADR-014), and can call it off until that day comes.
 */
const prisma = new PrismaClient();
let orgId = "";

test.beforeAll(async () => {
  orgId = (await prisma.user.findFirstOrThrow({ where: { email: "admin@eagle.test" }, select: { orgId: true } })).orgId!;
  await prisma.organization.update({ where: { id: orgId }, data: { stockBooksFrom: null, stockBooksOpenedAt: null } });
});
test.afterAll(async () => {
  await prisma.organization.update({ where: { id: orgId }, data: { stockBooksFrom: null, stockBooksOpenedAt: null } });
  await prisma.$disconnect();
});

const stockBooksFrom = async () =>
  (await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { stockBooksFrom: true } })).stockBooksFrom;

test("pick the month the stock books start, then call it off", async ({ page }) => {
  await signInAs(page.request, "admin");
  await page.goto("/finance/setup");
  await expect(page.getByText("Stock and supplier bills in the books")).toBeVisible();

  const start = page.getByLabel("Start on");
  const second = await start.locator("option").nth(1).getAttribute("value");
  await start.selectOption(second!);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByText(/^Starts on /)).toBeVisible({ timeout: 20_000 });
  await expect.poll(stockBooksFrom).not.toBeNull();
  await page.locator("form", { hasText: "Stock and supplier bills in the books" }).screenshot({ path: "test-results/stock-books-setup.png" });

  await page.getByRole("button", { name: "Don't start" }).click();
  await expect(page.getByText(/^Starts on /)).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(stockBooksFrom).toBeNull();
});
