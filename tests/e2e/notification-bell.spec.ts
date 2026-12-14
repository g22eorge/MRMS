import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

/** Closing notifications one at a time, and going to what each is about (13 Dec 2026). */

const baseUrl = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";
const password = process.env.E2E_SEED_PASSWORD ?? "password123";
const prisma = new PrismaClient();

test.afterAll(() => prisma.$disconnect());

for (const [size, viewport] of [["desktop", { width: 1280, height: 850 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`a notification closes, stays closed and opens its page (${size})`, async ({ browser }) => {
    const user = await prisma.user.findFirstOrThrow({ where: { email: "admin@eagle.test" } });
    await prisma.notification.deleteMany({ where: { userId: user.id } });
    const add = (type: "PAYABLE_DUE" | "REPAIR_REQUEST_RECEIVED" | "STOCK_LOW", title: string, message: string) =>
      prisma.notification.create({ data: { type, title, message, channel: "DASHBOARD", userId: user.id, orgId: user.orgId! } });
    await add("STOCK_LOW", "Stock to reorder", "3 items are at or below the reorder level.");
    await add("PAYABLE_DUE", "Supplier bill due", "One bill is due tomorrow.");
    await add("REPAIR_REQUEST_RECEIVED", "New repair request", "A customer sent a repair request for a laptop with a very long description of what is wrong with it.");

    const context = await browser.newContext({ baseURL: baseUrl, viewport });
    const login = await context.request.post(`${baseUrl}/api/login`, { data: { email: user.email, password }, headers: { origin: baseUrl } });
    expect(login.ok()).toBeTruthy();
    const page = await context.newPage();
    await page.goto("/dashboard");
    const bell = page.getByRole("button", { name: /notification/i }).first();
    await bell.click();

    const close = page.getByRole("button", { name: "Close: Stock to reorder" });
    await expect(close).toBeVisible();
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/bell-${size}.png` });
    const box = await close.boundingBox();
    expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(40);
    // It leaves the list before the server has answered, so a reload waits for the answer.
    const saved = page.waitForResponse((r) => /\/api\/notifications\/[^/?]+$/.test(r.url()) && r.request().method() === "POST");
    await close.click();
    await expect(close).toHaveCount(0);
    expect((await saved).ok()).toBeTruthy();
    await expect(page.getByRole("button", { name: "Close: Supplier bill due" })).toBeVisible();

    await page.reload();
    await bell.click();
    await expect(page.getByText("Supplier bill due")).toBeVisible();
    await expect(page.getByText("Stock to reorder", { exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: /^(?!Close).*New repair request/ }).click();
    await expect(page).toHaveURL(/\/intake/);

    // The service not answering must not look like a closed notification.
    await page.route("**/api/notifications/*", (route) => route.fulfill({ status: 500, body: "{}" }));
    await bell.click();
    await page.getByRole("button", { name: "Close: Supplier bill due" }).click();
    await page.waitForTimeout(1500);
    await expect(page.getByRole("button", { name: "Close: Supplier bill due" })).toBeVisible();
    await context.close();
  });
}

test("the front desk has the bell and can close a client's reply", async ({ browser }) => {
  const user = await prisma.user.findFirstOrThrow({ where: { role: "FRONT_DESK", email: { endsWith: "@eagle.test" } } });
  await prisma.notification.deleteMany({ where: { userId: user.id } });
  await prisma.notification.create({ data: { type: "PORTAL_MESSAGE", title: "WhatsApp reply from Amina", message: `Is my laptop ready? ${"I need it for work on Monday, please call me. ".repeat(6)}`, channel: "DASHBOARD", userId: user.id, orgId: user.orgId! } });
  const context = await browser.newContext({ baseURL: baseUrl, viewport: { width: 375, height: 812 } });
  const login = await context.request.post(`${baseUrl}/api/login`, { data: { email: user.email, password }, headers: { origin: baseUrl } });
  expect(login.ok()).toBeTruthy();
  const page = await context.newPage();
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /notification/i }).first().click();
  await expect(page.getByText("Is my laptop ready?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Notification settings" })).toHaveCount(0);
  await page.waitForTimeout(400);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/bell-frontdesk.png` });
  await page.getByRole("button", { name: "Close: WhatsApp reply from Amina" }).click();
  await expect(page.getByText("Is my laptop ready?")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.goto("/settings/notifications");
  await expect(page).not.toHaveURL(/settings\/notifications/);
  await context.close();
});
