import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

import { signInAs } from "./fixtures/sign-in";
import { docNo } from "../../lib/document-number-display";

/** A purchase already received stocks the item, bills it once, and moves no money until it is paid. */
const prisma = new PrismaClient();
// Each run adds suppliers, and the plan allows 100 active ones: past that,
// "Add supplier" is refused and these tests fail. Archive what the tests
// made, as a person would, before and after.
const archiveTestSuppliers = () =>
  prisma.supplier.updateMany({ where: { name: { startsWith: "E2E " }, isActive: true }, data: { isActive: false } });
test.beforeAll(archiveTestSuppliers);
test.afterAll(async () => {
  await archiveTestSuppliers();
  await prisma.$disconnect();
});

test("recording a purchase already received makes its supplier bill", async ({ page }) => {
  await signInAs(page.request, "admin");
  await page.goto("/inventory/purchase-orders/new?fast=1");
  const supplier = `E2E Supplier ${Date.now()}`;
  await page.getByRole("button", { name: "New supplier" }).click();
  await page.getByLabel("Name of the new supplier").fill(supplier);
  await page.getByRole("button", { name: "Add supplier" }).click();
  await expect(page.getByLabel("Name of the new supplier")).toHaveCount(0);
  await page.getByLabel("What it is, line 1").filter({ visible: true }).fill("Test screens");
  await page.getByLabel("How many for line 1").filter({ visible: true }).fill("3");
  await page.getByLabel("Cost each for line 1").filter({ visible: true }).fill("50000");
  await page.getByRole("button", { name: "Save and add to stock" }).click();
  // One save makes the order, the delivery, the stock and the bill.
  await expect(page.getByText("The supplier bill is ready to pay.")).toBeVisible({ timeout: 20_000 });

  const { id: supplierId } = await prisma.supplier.findFirstOrThrow({ where: { name: supplier }, select: { id: true } });
  const bills = await prisma.supplierBill.findMany({ where: { supplierId }, include: { items: true, payments: true } });
  expect(bills).toHaveLength(1);
  const [bill] = bills;
  expect(Number(bill.totalAmount)).toBe(150_000);
  expect(Number(bill.paidAmount)).toBe(0);
  expect(bill.status).toBe("POSTED");
  expect(bill.payments).toHaveLength(0);
  expect(bill.items.map((i) => [i.description, i.quantity])).toEqual([["Test screens", 3]]);
  const grn = await prisma.goodsReceived.findFirstOrThrow({ where: { supplierId } });
  expect(bill.grnId).toBe(grn.id);
  expect(bill.poId).toBe(grn.poId);
  expect(bill.branchId).toBe(grn.branchId);
  // Typed by hand, so it became a stock item, at what it cost.
  const received = await prisma.goodsReceivedItem.findFirstOrThrow({ where: { grnId: grn.id }, include: { part: true } });
  expect([received.part?.name, Number(received.part?.qtyOnHand) >= 3]).toEqual(["Test screens", true]);

  await page.getByRole("link", { name: new RegExp(docNo(bill.billNumber)) }).first().click();
  await expect(page).toHaveURL(/supplier-bills/, { timeout: 20_000 });
  await expect(page.getByText("To pay").first()).toBeVisible();

  // A purchase recorded by mistake: the delivery says which bill to cancel,
  // and once that is done it can be undone and shows nothing owed.
  const undo = async () => {
    await page.goto(`/inventory/goods-received/${grn.id}`);
    await page.getByRole("button", { name: `More for ${grn.grnNumber}` }).click();
    await page.getByRole("button", { name: "Undo this delivery" }).click();
  };
  await undo();
  await expect(page.getByText(`this GRN is billed on ${bill.billNumber}. Cancel the bill first.`).first()).toBeVisible();
  await prisma.supplierBill.update({ where: { id: bill.id }, data: { status: "CANCELLED" } });
  await undo();
  await expect.poll(async () => (await prisma.goodsReceived.findUniqueOrThrow({ where: { id: grn.id } })).status).toBe("CANCELLED");
  await expect(page.getByText("Not billed yet").first()).toBeVisible();
});

test("an order only sent to the supplier is not billed", async ({ page }) => {
  await signInAs(page.request, "admin");
  await page.goto("/inventory/purchase-orders/new");
  const supplier = `E2E Order ${Date.now()}`;
  await page.getByRole("button", { name: "New supplier" }).click();
  await page.getByLabel("Name of the new supplier").fill(supplier);
  await page.getByRole("button", { name: "Add supplier" }).click();
  await expect(page.getByLabel("Name of the new supplier")).toHaveCount(0);
  await page.getByLabel("What it is, line 1").filter({ visible: true }).fill("Ordered screens");
  await page.getByLabel("Cost each for line 1").filter({ visible: true }).fill("1000");
  await page.getByRole("button", { name: "Mark as ordered" }).click();
  await expect(page).toHaveURL(/purchase-orders\/(?!new)/);
  const { id: supplierId } = await prisma.supplier.findFirstOrThrow({ where: { name: supplier }, select: { id: true } });
  expect(await prisma.supplierBill.count({ where: { supplierId } })).toBe(0);
});
