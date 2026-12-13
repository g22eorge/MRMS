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
    await close.click();
    await expect(close).toHaveCount(0);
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
