import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

import { signInAs } from "./fixtures/sign-in";

/**
 * A bill saved as a draft is not owed until it is posted, can be changed while
 * nothing is paid on it, and a supplier's credit note settles part of it.
 */
const prisma = new PrismaClient();
const archiveTestSuppliers = () =>
  prisma.supplier.updateMany({ where: { name: { startsWith: "E2E " }, isActive: true }, data: { isActive: false } });
test.beforeAll(archiveTestSuppliers);
test.afterAll(async () => {
  await archiveTestSuppliers();
  await prisma.$disconnect();
});

test("draft, change, post, then a credit note settles part of the bill", async ({ page }) => {
  await signInAs(page.request, "admin");
  await page.goto("/inventory/supplier-bills/new");
  const supplier = `E2E Billing ${Date.now()}`;
  await page.getByRole("button", { name: "New supplier" }).click();
  await page.getByLabel("Name of the new supplier").fill(supplier);
  await page.getByRole("button", { name: "Add supplier" }).click();
  await expect(page.getByLabel("Name of the new supplier")).toHaveCount(0);
  await page.getByLabel("Item for line 1").filter({ visible: true }).fill("Chargers");
  await page.getByLabel("How many for line 1").filter({ visible: true }).fill("4");
  await page.getByLabel("Cost each for line 1").filter({ visible: true }).fill("10000");
  await page.getByRole("button", { name: "Save as draft" }).click();
  await expect(page).toHaveURL(/supplier-bills\/(?!new)/, { timeout: 20_000 });

  const { id: supplierId } = await prisma.supplier.findFirstOrThrow({ where: { name: supplier }, select: { id: true } });
  const draft = await prisma.supplierBill.findFirstOrThrow({ where: { supplierId } });
  expect(draft.status).toBe("DRAFT");
  expect(Number(draft.totalAmount)).toBe(40_000);
  await expect(page.getByText("Post the bill to record a payment.")).toBeVisible();

  // Changed while nothing is paid on it.
  await page.getByRole("link", { name: "Change", exact: true }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await page.getByLabel("Cost each for line 1").filter({ visible: true }).fill("12000");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/supplier-bills\/[^/]+$/, { timeout: 20_000 });
  await expect.poll(async () => Number((await prisma.supplierBill.findUniqueOrThrow({ where: { id: draft.id } })).totalAmount)).toBe(48_000);

  await page.getByRole("button", { name: "Post bill" }).click();
  await expect.poll(async () => (await prisma.supplierBill.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe("POSTED");

  // The supplier credits one charger.
  await page.getByRole("link", { name: "Credit note", exact: true }).click();
  await expect(page).toHaveURL(/supplier-credits\/new\?billId=/);
  await page.getByLabel("Item for line 1").filter({ visible: true }).fill("One charger faulty");
  await page.getByLabel("Cost each for line 1").filter({ visible: true }).fill("12000");
  await page.getByRole("button", { name: "Save credit note" }).click();
  await expect(page).toHaveURL(/supplier-credits\/(?!new)/, { timeout: 20_000 });
  await expect(page.getByText("Used on bills")).toBeVisible();

  const bill = await prisma.supplierBill.findUniqueOrThrow({ where: { id: draft.id } });
  expect(bill.status).toBe("PART_PAID");
  expect(Number(bill.paidAmount)).toBe(12_000);
  expect(Number(bill.creditedAmount)).toBe(12_000);
  expect(await prisma.supplierPayment.count({ where: { billId: bill.id } })).toBe(0);
  // Once credited, the bill can no longer be changed.
  await page.goto(`/inventory/supplier-bills/${bill.id}`);
  await expect(page.getByText("Credited").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Change", exact: true })).toHaveCount(0);
});
