import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

import { signInAs } from "./fixtures/sign-in";

/**
 * Finance > Expenses (owner, 2026-12-23): an expense carries its VAT, 6%
 * withheld for URA and who was paid; a wrong one is voided, kept on file
 * under Void and out of every total.
 */
const prisma = new PrismaClient();
const description = `E2E office rent ${Date.now()}`;

test.afterAll(async () => {
  await prisma.$disconnect();
});

const saved = () =>
  prisma.expense.findFirst({
    where: { description },
    select: { id: true, taxAmount: true, withholdingAmount: true, payee: true, payeeTin: true, voidedAt: true, voidReason: true },
  });

test("record an expense with VAT and tax withheld, then void it", async ({ page }) => {
  await signInAs(page.request, "admin");
  await page.goto("/finance/expenses");
  await page.getByRole("button", { name: "Record expense", exact: true }).click();

  const dialog = page.getByRole("dialog");
  await dialog.locator('input[name="description"]').fill(description);
  await dialog.locator('input[name="amount"]').fill("118000");
  await dialog.locator('select[name="method"]').selectOption("CASH");
  await dialog.getByText("More: VAT, who was paid").click();
  await dialog.locator('input[name="taxAmount"]').fill("18000");
  await dialog.getByLabel("Withhold 6% for URA").check();
  await dialog.locator('input[name="payee"]').fill("Kampala Landlord Ltd");
  await dialog.locator('input[name="payeeTin"]').fill("1000123456");
  await dialog.getByRole("button", { name: "Save expense" }).click();

  await expect.poll(async () => Number((await saved())?.withholdingAmount ?? 0), { timeout: 30_000 }).toBe(6000);
  const row = (await saved())!;
  expect(Number(row.taxAmount)).toBe(18000);
  expect(row.payee).toBe("Kampala Landlord Ltd");
  expect(row.payeeTin).toBe("1000123456");

  await page.goto(`/finance/expenses?q=${encodeURIComponent(description)}`);
  // The table: the phone card holds the same words, hidden at this width.
  await expect(page.getByRole("cell", { name: "Kampala Landlord Ltd" })).toBeVisible();
  await expect(page.getByRole("cell", { name: /VAT 18,000/ })).toBeVisible();
  await page.screenshot({ path: "test-results/expense-vat-list.png" });

  await page.goto(`/finance/expenses?q=${encodeURIComponent(description)}&edit=${row.id}`);
  const edit = page.getByRole("dialog");
  await expect(edit.locator('input[name="taxAmount"]')).toHaveValue("18000");
  await expect(edit.getByLabel("Withhold 6% for URA")).toBeChecked();
  await expect(edit.getByText("Receipt", { exact: true })).toBeVisible();
  await edit.screenshot({ path: "test-results/expense-vat-edit.png" });

  await page.goto(`/finance/expenses?q=${encodeURIComponent(description)}`);
  const menu = page.getByRole("button", { name: "Expense actions" }).first();
  await menu.scrollIntoViewIfNeeded();
  await menu.click();
  await page.locator('input[name="reason"]').fill("Entered twice");
  await page.getByRole("button", { name: "Void", exact: true }).click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();

  await expect.poll(async () => (await saved())?.voidReason ?? null, { timeout: 30_000 }).toBe("Entered twice");
  await page.goto(`/finance/expenses?q=${encodeURIComponent(description)}`);
  await expect(page.getByRole("cell", { name: "Kampala Landlord Ltd" })).toHaveCount(0);
  await page.goto(`/finance/expenses?q=${encodeURIComponent(description)}&status=void`);
  await expect(page.getByRole("cell", { name: /Entered twice/ })).toBeVisible();
  await page.screenshot({ path: "test-results/expense-void-tab.png" });
});
