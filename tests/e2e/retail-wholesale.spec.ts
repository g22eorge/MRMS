/**
 * E2E: a shop and a wholesaler at work (ADR-015). The till sells by barcode and
 * by serial number, a wholesale client gets the wholesale price, and a sale on
 * credit stops at the client's limit until an administrator allows it.
 */
import { expect, test, type Page } from "@playwright/test";
import { OrgModule, PrismaClient } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";

import { signUpModulesFor } from "../../lib/trades/modules";
import { destroyE2eOrg } from "./fixtures/destroy-org";
import { e2eMainBranch } from "./fixtures/main-branch";

process.env.DATABASE_URL = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;

const prisma = new PrismaClient();
const baseUrl = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";
const password = "Convert123!";
const SLUGS = { retail: "e2e-shop-retail", wholesale: "e2e-shop-wholesale" };

async function business(tradeKey: keyof typeof SLUGS) {
  const slug = SLUGS[tradeKey];
  await destroyE2eOrg(prisma, slug);
  const org = await prisma.organization.create({
    data: { slug, name: `E2E ${tradeKey}`, tradeKey, billingStatus: "ACTIVE", plan: "GROWTH", baseCurrency: "UGX", supportedCurrencies: "UGX" },
  });
  await prisma.orgModuleGrant.createMany({ data: signUpModulesFor(tradeKey).map((module) => ({ orgId: org.id, module: module as OrgModule })) });
  const branchId = await e2eMainBranch(prisma, org.id);
  const email = `${slug}-admin@example.invalid`;
  const set = { orgId: org.id, role: "ADMIN" as const, isActive: true, emailVerified: true };
  const user = await prisma.user.upsert({ where: { email }, update: set, create: { ...set, name: "Shop owner", email } });
  await prisma.account.deleteMany({ where: { userId: user.id, providerId: "credential" } });
  await prisma.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: await hashPassword(password) } });
  const location = await prisma.stockLocation.create({ data: { orgId: org.id, branchId, name: "Main store", isActive: true, isDefault: true } });
  const item = async (name: string, qty: number, extra: Record<string, unknown> = {}) => {
    const part = await prisma.part.create({ data: { orgId: org.id, sku: `E2E-${name.replace(/\W/g, "")}`, name, unitCost: 1000, sellingPrice: 2000, qtyOnHand: qty, ...extra } });
    await prisma.partLocationStock.create({ data: { orgId: org.id, partId: part.id, locationId: location.id, qtyOnHand: qty } });
    return part;
  };
  return { orgId: org.id, email, locationId: location.id, item };
}

async function login(page: Page, email: string) {
  await expect(async () => {
    const res = await page.request.post(`${baseUrl}/api/login`, { data: { email, password }, headers: { origin: baseUrl } });
    expect(res.ok(), `sign in as ${email}`).toBeTruthy();
  }).toPass({ timeout: 70_000, intervals: [500, 5000, 20_000] });
}

const lines = (orgId: string) => prisma.saleItem.findMany({ where: { sale: { orgId } }, orderBy: { createdAt: "asc" }, include: { serials: true } });
const qty = async (id: string) => Number((await prisma.part.findUniqueOrThrow({ where: { id } })).qtyOnHand);

test.afterAll(async () => {
  for (const slug of Object.values(SLUGS)) await destroyE2eOrg(prisma, slug);
  await prisma.$disconnect();
});

test("a shop sells by barcode and serial number, then starts the next sale", async ({ page }) => {
  const shop = await business("retail");
  const soap = await shop.item("Bar soap", 10, { barcode: "6001234567890", reorderLevel: 9 });
  const phone = await shop.item("Smart phone", 1, { trackSerials: true, sellingPrice: 500_000 });
  await prisma.itemSerial.create({ data: { orgId: shop.orgId, partId: phone.id, locationId: shop.locationId, serial: "IMEI777" } });
  await login(page, shop.email);

  await page.goto("/dashboard");
  const main = page.locator("main");
  await expect(main.getByText("Sales today").filter({ visible: true }).first()).toBeVisible();
  await expect(main.getByText("Out of stock").filter({ visible: true }).first()).toBeVisible();
  await expect(main.getByRole("link", { name: "New job" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/shop-dashboard.png", fullPage: true });

  await page.goto("/pos");
  await page.getByRole("button", { name: "New sale" }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/pos\/.+/);
  const scan = page.getByLabel("Scan or find an item");
  for (const [code, count, units] of [["6001234567890", 1, 1], ["6001234567890", 1, 2], ["imei777", 2, 1]] as const) {
    await scan.fill(code);
    await scan.press("Enter");
    await expect.poll(async () => { const all = await lines(shop.orgId); return [all.length, all.at(-1)?.quantity]; }, { timeout: 20_000 }).toEqual([count, units]);
    await expect(scan).toHaveValue("");
  }
  // The row shows what the scans added, or saving it would undo them.
  await expect(page.getByLabel("Quantity", { exact: true }).filter({ visible: true }).first()).toHaveValue("2");
  expect((await lines(shop.orgId))[1].serials.map((s) => s.serial)).toEqual(["IMEI777"]);
  expect([await qty(soap.id), await qty(phone.id)]).toEqual([8, 0]);
  await page.screenshot({ path: "test-results/shop-till.png", fullPage: true });

  await scan.fill("nothing-has-this");
  await scan.press("Enter");
  await expect(page.getByText('Nothing has the code "nothing-has-this".').first()).toBeVisible();

  const first = page.url();
  await page.getByLabel(/^Amount/).filter({ visible: true }).first().fill("504000");
  await page.getByRole("button", { name: "Save payment" }).filter({ visible: true }).first().click();
  await expect.poll(async () => (await prisma.sale.findFirstOrThrow({ where: { orgId: shop.orgId } })).status, { timeout: 20_000 }).toBe("PAID");
  await page.getByRole("button", { name: "New sale" }).filter({ visible: true }).first().click();
  await expect.poll(() => prisma.sale.count({ where: { orgId: shop.orgId } }), { timeout: 20_000 }).toBe(2);
  await expect(page).not.toHaveURL(first);

  await page.goto(`/inventory/${phone.id}`);
  await expect(main.getByText("IMEI777").filter({ visible: true }).first()).toBeVisible();
  await expect(main.getByText(/^Sold, /).filter({ visible: true }).first()).toBeVisible();
  await page.screenshot({ path: "test-results/shop-item-serials.png", fullPage: true });
});

test("an item gets its sizes, and labels to print", async ({ page }) => {
  const shop = await business("retail");
  const shirt = await shop.item("Polo shirt", 4);
  await login(page, shop.email);
  await page.goto(`/inventory/${shirt.id}`);
  await page.getByRole("button", { name: "Add sizes or colours" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add sizes or colours" });
  await dialog.getByLabel("Choices, with commas").first().fill("S, M, L");
  await page.screenshot({ path: "test-results/shop-variants.png" });
  await dialog.getByRole("button", { name: "Add 2 items" }).click();
  await expect.poll(() => prisma.part.count({ where: { orgId: shop.orgId, groupId: { not: null } } }), { timeout: 20_000 }).toBe(3);
  await page.goto(`/inventory/${shirt.id}`);
  await page.screenshot({ path: "test-results/shop-item-sizes.png", fullPage: true });
  const labels = await page.request.get(`/api/inventory/labels?item=${shirt.id}&count=3&paper=sheet&price=1&pack=0`);
  expect(labels.headers()["content-type"]).toContain("application/pdf");
  expect((await labels.body()).subarray(0, 4).toString()).toBe("%PDF");
});

test("a wholesale client gets the wholesale price, and credit stops at the limit", async ({ page }) => {
  const shop = await business("wholesale");
  await shop.item("Sugar 1kg", 500, { barcode: "6009999999999", wholesalePrice: 1500, wholesaleMinQty: 100, packName: "Bag", packSize: 20, packBarcode: "6008888888888" });
  const client = await prisma.client.create({ data: { orgId: shop.orgId, fullName: "Kikuubo Trader", phone: "+256700555444" } });
  await login(page, shop.email);

  await page.goto(`/clients/${client.id}?edit=1`);
  await page.getByLabel("Always gets wholesale prices").check();
  await page.getByLabel(/^Credit limit/).fill("20000");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(async () => { const c = await prisma.client.findUniqueOrThrow({ where: { id: client.id } }); return [c.wholesale, Number(c.creditLimit)]; }, { timeout: 20_000 }).toEqual([true, 20_000]);

  await page.goto("/pos");
  await page.getByRole("button", { name: "New sale" }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/pos\/.+/);
  await page.getByRole("textbox", { name: "Client", exact: true }).fill("Kikuubo");
  await page.getByRole("button", { name: /Kikuubo Trader/ }).click();
  await expect(page.getByText(/wholesale prices/).first()).toBeVisible();
  const scan = page.getByLabel("Scan or find an item");
  await scan.fill("6008888888888");
  await scan.press("Enter");
  // One bag of 20 at 1,500 each.
  await expect.poll(async () => (await lines(shop.orgId)).map((l) => Number(l.lineTotal)), { timeout: 20_000 }).toEqual([30_000]);
  await expect(page.getByRole("button", { name: "Allow it" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sell on credit" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/wholesale-limit.png", fullPage: true });
  await page.getByRole("button", { name: "Allow it" }).click();
  await page.getByRole("button", { name: "Allow it" }).last().click();
  await expect.poll(async () => (await prisma.sale.findFirstOrThrow({ where: { orgId: shop.orgId } })).creditAt !== null, { timeout: 20_000 }).toBe(true);
  expect(await prisma.systemAuditEvent.count({ where: { orgId: shop.orgId, action: "CREDIT_LIMIT_ALLOWED" } })).toBe(1);

  await page.goto("/dashboard");
  await expect(page.locator("main").getByText("Over their credit limit").filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator("main").getByRole("link", { name: "Kikuubo Trader" }).filter({ visible: true }).first()).toBeVisible();
  await page.screenshot({ path: "test-results/wholesale-dashboard.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  // No jobs here, so the till takes that place on the phone's bar.
  await expect(page.getByRole("navigation").locator('a[href="/pos"]').filter({ visible: true }).first()).toBeVisible();
  await page.screenshot({ path: "test-results/wholesale-dashboard-phone.png" });
  await page.goto("/pos");
  await page.getByRole("button", { name: "New sale" }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/pos\/.+/);
  for (const units of [1, 2]) {
    await scan.fill("6009999999999");
    await scan.press("Enter");
    await expect.poll(async () => (await lines(shop.orgId)).at(-1)?.quantity, { timeout: 20_000 }).toBe(units);
    await expect(page.locator('input[id^="item-quantity-card-"]')).toHaveValue(String(units));
  }
  await page.screenshot({ path: "test-results/wholesale-till-phone.png", fullPage: true });
});
