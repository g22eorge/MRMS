/**
 * E2E: the public "send in a repair" slip, on a phone.
 *
 * On the first step the message about what is missing sat above the screen, so
 * Continue looked as if it did nothing. The slip also took a drop-off day in
 * the past and an email that was not an address.
 */
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

process.env.DATABASE_URL = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;

const prisma = new PrismaClient();
const PHONE = "0700555987";
const API = "http://care.localhost:4173/api/repair-requests";

async function clear() {
  const ids = (await prisma.repairRequest.findMany({ where: { phone: "+256700555987" }, select: { id: true } })).map((r) => r.id);
  await prisma.outboundMessage.deleteMany({ where: { repairRequestId: { in: ids } } });
  await prisma.repairRequest.deleteMany({ where: { id: { in: ids } } });
  // A few sends an hour from one address; the count outlives a run.
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: "repair-request:" } } });
}

test.beforeEach(clear);
test.afterAll(clear);

test("says what is missing where it can be seen, and refuses a bad email or a past day", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("http://care.localhost:4173/");
  const slip = page.locator("#book");
  const proceed = slip.getByRole("button", { name: "Continue" });

  // The first press can land before the page is ready to answer it.
  await expect(async () => {
    await proceed.click();
    await expect(slip.getByText("Choose what kind of device it is.")).toBeInViewport({ timeout: 1000 });
  }).toPass({ timeout: 15000 });

  await slip.getByText("Windows", { exact: true }).click();
  await slip.getByLabel("Make").fill("HP");
  await slip.getByLabel("What's it doing?").fill("Fan is loud");
  await proceed.click();

  await expect(slip.getByRole("heading", { name: "How do we reach you?" })).toBeInViewport();
  await slip.getByLabel("Your name").fill("Test Person");
  await slip.getByLabel("Phone number").fill(PHONE);
  await slip.getByLabel("Email").fill("not-an-email");
  await proceed.click();
  await expect(slip.getByText("That email address does not look right.")).toBeInViewport();
  await slip.getByLabel("Email").fill("");
  await proceed.click();

  await expect(slip.getByRole("heading", { name: "Getting it to us" })).toBeInViewport();
  const send = slip.getByRole("button", { name: "Send it in" });
  await slip.getByLabel("Which day will you bring it?").fill("2020-01-01");
  await send.click();
  await expect(slip.getByText("That day has passed.")).toBeInViewport();
  await slip.getByLabel("Which day will you bring it?").fill("2099-01-01");
  await send.click();
  await expect(slip.getByRole("heading", { name: "Booked in" })).toBeInViewport({ timeout: 15000 });

  const saved = await prisma.repairRequest.findMany({ where: { phone: "+256700555987" } });
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ brand: "HP", email: null, preferredDropoffDate: "2099-01-01" });
});

test("the server refuses the same things, in plain words", async ({ request }) => {
  const base = {
    customer_name: "Test Person", phone: PHONE, device_type: "MAC", brand: "Apple", problem_description: "Slow",
    handover_method: "SELF_DROPOFF", preferred_dropoff_date: "2099-01-01",
  };
  const refusals: Array<[object, string]> = [
    [{ email: "not-an-email" }, "That email address does not look right. Check it, or leave it empty."],
    [{ preferred_dropoff_date: "2020-01-01" }, "That day has passed. Pick today or a later day."],
    [{ handover_method: "REQUEST_PICKUP", pickup_address: "Wandegeya", preferred_pickup_date: "2020-01-01" }, "That day has passed. Pick today or a later day."],
    [{ email: `a@${".".repeat(50_000)}@` }, "The email address is too long. Use at most 254 characters."],
    [{ email: [`a@${".".repeat(50_000)}@`] }, "That email address does not look right. Check it, or leave it empty."],
    [{ problem_description: "y".repeat(2001) }, "The description of the problem is too long. Use at most 2000 characters."],
  ];
  for (const [change, message] of refusals) {
    await clear();
    const answer = await request.post(API, { data: { ...base, ...change } });
    expect(answer.status()).toBe(400);
    expect((await answer.json()).errors).toEqual([message]);
  }
  expect(await prisma.repairRequest.count({ where: { phone: "+256700555987" } })).toBe(0);
});

test("on a computer, a refused press leaves the page where it was", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("http://care.localhost:4173/");
  const slip = page.locator("#book");
  await page.mouse.wheel(0, 500);
  await page.waitForFunction(() => window.scrollY > 0);
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => window.scrollY);
  await expect(async () => {
    await slip.getByRole("button", { name: "Continue" }).click();
    await expect(slip.getByText("Choose what kind of device it is.")).toBeInViewport({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(5);
});
