import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

import { signInAs } from "./fixtures/sign-in";
import { docNo } from "../../lib/document-number-display";

/** Goods on an invoice come from stock: asked when it is written, matched afterwards when it was not. */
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

async function stocked(orgId: string, name: string, qty: number) {
  // A freshly seeded database has no location until the app first needs one.
  const location =
    (await prisma.stockLocation.findFirst({ where: { orgId, isActive: true, isDefault: true }, select: { id: true } })) ??
    (await prisma.stockLocation.create({ data: { orgId, name: "Main store", isActive: true, isDefault: true }, select: { id: true } }));
  const part = await prisma.part.create({ data: { orgId, sku: `E2E-${Date.now()}`, name, unitCost: 40_000, qtyOnHand: qty } });
  await prisma.partLocationStock.create({ data: { orgId, partId: part.id, locationId: location.id, qtyOnHand: qty } });
  return part;
}

test("a new invoice asks for the stock item or a Service tick, and has no type to pick", async ({ page }) => {
  await signInAs(page.request, "admin");
  const admin = await prisma.user.findFirstOrThrow({ where: { email: "admin@eagle.test" }, select: { orgId: true } });
  const orgId = admin.orgId as string;
  const name = `E2E Laptop ${Date.now()}`;
  const part = await stocked(orgId, name, 2);
  const client = await prisma.client.create({ data: { orgId, fullName: `AAA E2E Buyer ${Date.now()}`, phone: `07${String(Date.now()).slice(-8)}` } });
  await page.goto("/documents/invoices");
  await page.getByRole("button", { name: "New Invoice" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "New invoice" });
  await expect(dialog.getByLabel("Invoice type")).toHaveCount(0);

  await dialog.getByLabel("Customer", { exact: true }).fill(client.fullName);
  await page.getByRole("button", { name: new RegExp(client.fullName) }).filter({ visible: true }).first().click();
  const item = dialog.getByLabel("Product or service").filter({ visible: true });
  await item.fill(name);
  await dialog.getByLabel("Price for line 1").filter({ visible: true }).fill("60000");
  await dialog.getByRole("button", { name: "Save invoice" }).click();
  await expect(dialog.getByText(`Pick "${name}" from stock, or tick Service.`)).toBeVisible();

  await item.focus();
  // The list is drawn for the phone and the desktop layout at once; the last is on top.
  await page.getByRole("button", { name: new RegExp(name) }).last().click();
  await expect(dialog.getByText("Stock item", { exact: true }).filter({ visible: true })).toBeVisible();
  await dialog.getByLabel("Price for line 1").filter({ visible: true }).fill("60000");
  await dialog.getByRole("button", { name: "Save invoice" }).click();
  await expect(page).toHaveURL(/documents\/invoices\/.+/, { timeout: 20_000 });
  await expect.poll(async () => (await prisma.part.findUniqueOrThrow({ where: { id: part.id } })).qtyOnHand.toString()).toBe("1");
  const line = await prisma.invoiceLine.findFirstOrThrow({ where: { sourceId: part.id }, include: { invoice: true } });
  expect(line.invoice.invoiceType).toBe("MERCHANDISE");
});

test("a paid invoice is matched to stock, and the match undone", async ({ page }) => {
  await signInAs(page.request, "admin");
  const admin = await prisma.user.findFirstOrThrow({ where: { email: "admin@eagle.test" }, select: { id: true, orgId: true } });
  const orgId = admin.orgId as string;
  const name = `E2E Tablet ${Date.now()}`;
  const part = await stocked(orgId, name, 3);
  const branch = await prisma.branch.findFirstOrThrow({ where: { orgId }, select: { id: true } });
  const invoice = await prisma.invoice.create({ data: {
    orgId, branchId: branch.id, invoiceNumber: `E2E-M-${Date.now()}`, invoiceType: "SERVICE", status: "PAID", totalAmount: 90_000, paidAmount: 90_000, paidAt: new Date(), costOfGoodsAt: new Date(), createdById: admin.id,
    lines: { create: [{ orgId, sourceType: "Custom", description: "Two tablets", quantity: 2, unitPrice: 45_000, lineTotal: 90_000 }] },
  } });
  await page.goto(`/documents/invoices/${invoice.id}`);
  await page.getByRole("button", { name: "Match to stock" }).filter({ visible: true }).click();
  const dialog = page.getByRole("dialog", { name: "Match to stock" });
  await dialog.getByLabel("Find a stock item").fill(name);
  await dialog.getByRole("searchbox", { name: "Find a stock item" }).fill(name);
  await dialog.getByText(name).click();
  await expect(dialog.getByText("Takes 2 out of stock.")).toBeVisible();
  await dialog.getByRole("button", { name: "Match", exact: true }).click();
  await expect(page.getByText(`From stock: ${name}`).filter({ visible: true })).toBeVisible();
  expect(Number((await prisma.part.findUniqueOrThrow({ where: { id: part.id } })).qtyOnHand)).toBe(1);
  expect(await prisma.systemAuditEvent.count({ where: { orgId, entityId: invoice.id, action: "INVOICE_LINE_MATCHED_TO_STOCK" } })).toBe(1);

  await page.getByRole("button", { name: "Undo match" }).filter({ visible: true }).click();
  await page.getByRole("dialog", { name: "Undo match" }).getByRole("button", { name: "Undo match" }).click();
  await expect(page.getByRole("button", { name: "Match to stock" }).filter({ visible: true })).toBeVisible();
  expect(Number((await prisma.part.findUniqueOrThrow({ where: { id: part.id } })).qtyOnHand)).toBe(3);
  const after = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
  expect([after.status, Number(after.totalAmount), Number(after.paidAmount)]).toEqual(["PAID", 90_000, 90_000]);
});

test("a purchase of something new can be matched, and the VAT charged does not change afterwards", async ({ page }) => {
  await signInAs(page.request, "admin");
  const admin = await prisma.user.findFirstOrThrow({ where: { email: "admin@eagle.test" }, select: { id: true, orgId: true } });
  const orgId = admin.orgId as string;
  const name = `E2E Projector ${Date.now()}`;
  const branch = await prisma.branch.findFirstOrThrow({ where: { orgId }, select: { id: true } });
  const rate = await prisma.taxRate.findFirst({ where: { orgId, isActive: true }, orderBy: { isDefault: "desc" } });
  const percent = Number(rate?.rate ?? 18);
  const tax = 1_000 * percent;
  const client = await prisma.client.create({ data: { orgId, fullName: `E2E VAT ${Date.now()}`, phone: `07${String(Date.now()).slice(-8)}` } });
  const invoice = await prisma.invoice.create({ data: {
    orgId, branchId: branch.id, clientId: client.id, invoiceNumber: `E2E-V-${Date.now()}`, invoiceType: "SERVICE", status: "ISSUED", totalAmount: 100_000 + tax, createdById: admin.id,
    lines: { create: [{ orgId, sourceType: "Custom", description: "Projector", quantity: 1, unitPrice: 100_000, taxAmount: tax, lineTotal: 100_000 }] },
  } });

  await page.goto("/inventory/purchase-orders/new?fast=1");
  await page.getByRole("button", { name: "New supplier" }).click();
  await page.getByLabel("Name of the new supplier").fill(`E2E Supplier ${Date.now()}`);
  await page.getByRole("button", { name: "Add supplier" }).click();
  await expect(page.getByLabel("Name of the new supplier")).toHaveCount(0);
  await page.getByLabel("What it is, line 1").filter({ visible: true }).fill(name);
  await page.getByLabel("Cost each for line 1").filter({ visible: true }).fill("70000");
  await page.getByRole("button", { name: "Save and add to stock" }).click();
  // One save makes the order, the delivery, the stock and the bill.
  await expect(page.getByText("The supplier bill is ready to pay.")).toBeVisible({ timeout: 20_000 });
  const part = await prisma.part.findFirstOrThrow({ where: { orgId, name } });
  expect([Number(part.qtyOnHand), Number(part.unitCost)]).toEqual([1, 70_000]);
  await prisma.part.update({ where: { id: part.id }, data: { taxable: false } });

  await page.goto(`/documents/invoices/${invoice.id}`);
  await page.getByRole("button", { name: "Match to stock" }).filter({ visible: true }).click();
  const dialog = page.getByRole("dialog", { name: "Match to stock" });
  await dialog.getByRole("searchbox", { name: "Find a stock item" }).fill(name);
  await dialog.getByText(name).click();
  await dialog.getByRole("button", { name: "Match", exact: true }).click();
  await expect(page.getByText(`From stock: ${name}`).filter({ visible: true })).toBeVisible();
  expect(Number((await prisma.invoiceLine.findFirstOrThrow({ where: { invoiceId: invoice.id } })).costAtSale)).toBe(70_000);

  await page.goto(`/documents/invoices/${invoice.id}?edit=1`);
  await page.getByLabel("Notes", { exact: true }).fill("Delivered");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(async () => (await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).notes).toBe("Delivered");
  expect(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).totalAmount)).toBe(100_000 + tax);
  expect(Number((await prisma.part.findUniqueOrThrow({ where: { id: part.id } })).qtyOnHand)).toBe(0);
});

test("goods never recorded as bought are added from the invoice, and billed once the cost is known", async ({ page }) => {
  await signInAs(page.request, "admin");
  const admin = await prisma.user.findFirstOrThrow({ where: { email: "admin@eagle.test" }, select: { id: true, orgId: true } });
  const orgId = admin.orgId as string;
  const name = `E2E Tower ${Date.now()}`;
  const branch = await prisma.branch.findFirstOrThrow({ where: { orgId }, select: { id: true } });
  const supplier = await prisma.supplier.create({ data: { orgId, name: `E2E Van ${Date.now()}` } });
  const invoice = await prisma.invoice.create({ data: {
    orgId, branchId: branch.id, invoiceNumber: `E2E-A-${Date.now()}`, invoiceType: "SERVICE", status: "PAID", totalAmount: 200_000, createdById: admin.id,
    lines: { create: [{ orgId, sourceType: "Custom", description: name, quantity: 2, unitPrice: 100_000, lineTotal: 200_000 }] },
  } });

  await page.goto(`/documents/invoices/${invoice.id}`);
  await page.getByRole("button", { name: "Add to inventory" }).filter({ visible: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add to inventory" });
  await expect(dialog.getByLabel("Item name")).toHaveValue(name);
  await expect(dialog.getByText("New stock item")).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Find it under Needs cost")).toBeVisible();

  const part = await prisma.part.findFirstOrThrow({ where: { orgId, name } });
  expect(Number(part.qtyOnHand)).toBe(0);
  const order = await prisma.purchaseOrder.findFirstOrThrow({ where: { orgId, items: { some: { partId: part.id } } }, include: { goodsReceivedNotes: true, supplierBills: true } });
  expect([order.status, order.goodsReceivedNotes.length, order.supplierBills.length]).toEqual(["RECEIVED", 1, 0]);

  // Waiting on its own list, and one click from the invoice.
  await page.goto(`/inventory/purchase-orders?status=needs-cost&q=${encodeURIComponent(name)}`);
  await expect(page.getByText(docNo(order.reference) ?? "").filter({ visible: true }).first()).toBeVisible();
  // Every such row has the same stand-in supplier, so it must name the goods.
  await expect(page.getByText(name, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await page.goto(`/documents/invoices/${invoice.id}`);
  await page.getByRole("link", { name: "Cost needed" }).filter({ visible: true }).click();
  await page.getByLabel("Supplier", { exact: false }).first().selectOption({ label: supplier.name });
  await page.getByLabel(/^Cost each/).fill("70000");
  await page.getByRole("button", { name: "Save and make the bill" }).click();
  // One save makes the order, the delivery, the stock and the bill.
  await expect(page.getByText("The supplier bill is ready to pay.")).toBeVisible({ timeout: 20_000 });

  const bill = await prisma.supplierBill.findFirstOrThrow({ where: { orgId, poId: order.id } });
  expect([Number(bill.totalAmount), Number(bill.paidAmount), bill.supplierId, bill.status]).toEqual([140_000, 0, supplier.id, "POSTED"]);
  expect(Number((await prisma.invoiceLine.findFirstOrThrow({ where: { invoiceId: invoice.id } })).costAtSale)).toBe(70_000);
  const after = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
  expect([Number(after.totalAmount), after.status]).toEqual([200_000, "PAID"]);
  await page.goto(`/documents/invoices/${invoice.id}`);
  await expect(page.getByText("Cost needed")).toHaveCount(0);
});

test("only an administrator is offered Add to inventory", async ({ page }) => {
  const admin = await prisma.user.findFirstOrThrow({ where: { email: "admin@eagle.test" }, select: { id: true, orgId: true } });
  const orgId = admin.orgId as string;
  const branch = await prisma.branch.findFirstOrThrow({ where: { orgId }, select: { id: true } });
  const invoice = await prisma.invoice.create({ data: {
    orgId, branchId: branch.id, invoiceNumber: `E2E-O-${Date.now()}`, invoiceType: "SERVICE", status: "PAID", totalAmount: 1_000, createdById: admin.id,
    lines: { create: [{ orgId, sourceType: "Custom", description: "Thing", quantity: 1, unitPrice: 1_000, lineTotal: 1_000 }] },
  } });
  await signInAs(page.request, "ops");
  await page.goto(`/documents/invoices/${invoice.id}`);
  await expect(page.getByText("Thing").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to inventory" })).toHaveCount(0);
});
