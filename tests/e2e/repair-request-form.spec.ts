/**
 * E2E: the public "send in a repair" slip, on a phone.
 *
 * On the first step the message about what is missing sat above the screen, so
 * Continue looked as if it did nothing. The slip also took a drop-off day in
 * the past and an email that was not an address.
 */
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { signInAs } from "./fixtures/sign-in";

process.env.DATABASE_URL = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;

const prisma = new PrismaClient();
const PHONE = "0700555987";
const API = "http://care.localhost:4173/api/repair-requests";

async function clear() {
  const ids = (await prisma.repairRequest.findMany({ where: { phone: "+256700555987" }, select: { id: true } })).map((r) => r.id);
  await prisma.outboundMessage.deleteMany({ where: { repairRequestId: { in: ids } } });
  await prisma.repairRequest.deleteMany({ where: { id: { in: ids } } });
  // A few sends an hour from one address; the count outlives a run.
  await prisma.rateLimit.deleteMany({ where: { OR: [{ key: { startsWith: "repair-request:" } }, { key: { startsWith: "repair-confirm-email:" } }] } });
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
  await slip.getByLabel("Phone number").fill("9700555987");
  await proceed.click();
  await expect(slip.getByText("That phone number does not look right.")).toBeInViewport();
  await slip.getByLabel("Phone number").fill(PHONE);
  await slip.getByLabel("Email").fill("not-an-email");
  await proceed.click();
  await expect(slip.getByText("That email address does not look right.")).toBeInViewport();
  await slip.getByLabel("Email").fill("test-person@example.invalid");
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
  expect(saved[0]).toMatchObject({ brand: "HP", email: "test-person@example.invalid", preferredDropoffDate: "2099-01-01" });
});

test("a customer who gave an email is sent a confirmation there, with nothing they typed in it", async ({ request }) => {
  const base = {
    customer_name: "Zebedee", phone: PHONE, device_type: "MAC", brand: "Quagga", problem_description: "Okapi",
    handover_method: "SELF_DROPOFF", preferred_dropoff_date: "2099-01-01",
  };
  const confirmations = () => prisma.outboundMessage.findMany({
    where: { type: "REPAIR_REQUEST_CONFIRMATION", channel: "EMAIL", repairRequest: { phone: "+256700555987" } },
    include: { repairRequest: { select: { requestNumber: true } } },
  });

  expect((await request.post(API, { data: base })).status()).toBe(200);
  expect(await confirmations()).toHaveLength(0);

  expect((await request.post(API, { data: { ...base, email: "zebedee@example.invalid" } })).status()).toBe(200);
  const sent = await confirmations();
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toBe("zebedee@example.invalid");
  // Written and tried, but email is switched off for these tests.
  expect(sent[0].lastErrorCode).toBe("NOT_CONFIGURED");
  expect(sent[0].subject).toContain(sent[0].repairRequest!.requestNumber);
  for (const typed of ["Zebedee", "Quagga", "Okapi"]) expect(sent[0].body).not.toContain(typed);
});

test("one address is sent only a few confirmations a day, however many requests name it", async ({ request }) => {
  for (let i = 0; i < 4; i += 1) {
    const answer = await request.post(API, {
      data: {
        customer_name: "Test Person", phone: ["0700555987", "700 555 987", "(0700) 555-987", "256700555987"][i], email: i % 2 ? "Same@example.invalid" : "same@example.invalid", device_type: "MAC", brand: "Apple",
        problem_description: "Slow", handover_method: "SELF_DROPOFF", preferred_dropoff_date: "2099-01-01",
      },
    });
    expect(answer.status()).toBe(200);
  }
  // The same number, however it was written, is saved one way.
  const mine = { phone: "+256700555987" };
  expect(await prisma.repairRequest.count({ where: mine })).toBe(4);
  expect(await prisma.outboundMessage.count({ where: { type: "REPAIR_REQUEST_CONFIRMATION", channel: "EMAIL", repairRequest: mine } })).toBe(3);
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
    [{ phone: "9700555987" }, "That phone number does not look right. Check it. Outside Uganda, start with + and the country code."],
    [{ email: "a@x.com,b@y.com" }, "That email address does not look right. Check it, or leave it empty."],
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

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const picture = (name: string) => ({ name, mimeType: "image/png", buffer: PNG });

for (const arrives of [true, false]) {
  test(`up to three photos go with a request, and the customer is told when they ${arrives ? "arrive" : "do not"}`, async ({ page }) => {
    const sent: Array<{ token: string; body: string }> = [];
    // No photo store is connected in these tests; the route itself is covered by request-photos.test.ts.
    await page.route("**/api/repair-requests/photos", async (route) => {
      const first = sent.push({ token: route.request().headers()["x-photo-token"] ?? "", body: route.request().postDataBuffer()?.toString("latin1") ?? "" });
      // Slow enough to see that the receipt does not wait for the photos.
      await new Promise((done) => setTimeout(done, 1500));
      return arrives || first !== 1 ? route.fulfill({ json: { ok: true } }) : route.fulfill({ status: 400, json: { error: "no" } });
    });
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto("http://care.localhost:4173/");
    const slip = page.locator("#book");
    const proceed = slip.getByRole("button", { name: "Continue" });
    await expect(async () => {
      await proceed.click();
      await expect(slip.getByText("Choose what kind of device it is.")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15000 });

    const box = slip.locator('input[type="file"]');
    await box.setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
    await expect(slip.getByText("Only JPG, PNG or WebP photos can be added.")).toBeVisible();
    await box.setInputFiles([picture("1.png"), picture("2.png"), picture("3.png"), picture("4.png")]);
    await expect(slip.getByText("You can add up to 3 photos.")).toBeVisible();
    await expect(slip.getByRole("img", { name: /^Photo \d$/ })).toHaveCount(3);
    await expect(box).toHaveCount(0);
    await slip.getByRole("button", { name: "Remove photo 3" }).click();
    await expect(box).toBeFocused();
    await expect(slip.getByRole("img", { name: /^Photo \d$/ })).toHaveCount(2);

    await slip.getByText("Windows", { exact: true }).click();
    await slip.getByLabel("Make").fill("HP");
    await slip.getByLabel("What's it doing?").fill("Fan is loud");
    await proceed.click();
    await slip.getByLabel("Your name").fill("Test Person");
    await slip.getByLabel("Phone number").fill(PHONE);
    await proceed.click();
    await slip.getByLabel("Which day will you bring it?").fill("2099-01-01");
    await slip.getByRole("button", { name: "Send it in" }).click();
    await expect(slip.getByRole("heading", { name: "Booked in" })).toBeVisible({ timeout: 15000 });
    await expect(slip.getByText("Sending your photos. Keep this page open.")).toBeVisible();

    const [saved] = await prisma.repairRequest.findMany({ where: { phone: "+256700555987" } });
    await expect.poll(() => sent.length).toBe(2);
    for (const { token, body } of sent) {
      expect(token.startsWith(`${saved.id}.`)).toBe(true);
      // Redrawn as a JPEG, which leaves out where it was taken.
      expect(body).toContain("image/jpeg");
    }
    if (arrives) await expect(slip.getByText("Your photos have reached us.")).toBeVisible();
    else await expect(slip.getByText("1 of your 2 photos did not reach us. Please send it on WhatsApp.")).toBeVisible();
  });
}

test("staff see a request's photos in Intake, and nobody else can open one", async ({ page, request, browser }) => {
  test.setTimeout(4 * 60_000);
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: "admin@eagle.test" } });
  const branch = await prisma.branch.findFirstOrThrow({ where: { orgId: admin.orgId! } });
  const asked = await prisma.repairRequest.create({
    data: {
      orgId: admin.orgId!, branchId: branch.id, requestNumber: "E2E-PHOTO-1", customerName: "Photo Person", phone: "+256700555987", deviceType: "MAC", brand: "Apple",
      problemDescription: "Cracked", handoverMethod: "SELF_DROPOFF", photos: { create: [{ orgId: admin.orgId!, url: "jobs/e2e/request.png", mimeType: "image/png" }] },
    },
    include: { photos: true },
  });
  const address = `/api/repair-requests/photos/${asked.photos[0].id}`;
  expect((await request.get(address)).status()).toBe(401);

  // Someone who may not open Intake may not open its photos either.
  const other = await browser.newContext({ baseURL: "http://127.0.0.1:4173" });
  await signInAs(other.request, "exttech");
  expect((await other.request.get(address)).status()).toBe(403);
  await other.close();

  await signInAs(page.request, "admin");
  // Allowed, but no photo store is connected here.
  expect((await page.request.get(address)).status()).toBe(404);
  await page.route(`**${address}`, (route) => route.fulfill({ contentType: "image/png", body: PNG }));
  await page.goto(`/intake/${asked.id}`);
  await expect(page.getByRole("img", { name: "Client photo 1" })).toBeVisible();
});
