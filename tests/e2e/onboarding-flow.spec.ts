/**
 * E2E: Fresh registration → onboarding → dashboard (commercial path).
 *
 * A brand-new user must go register → workspace setup → working dashboard
 * with no global-error page. Guards the reported app.* failure where new
 * registrations died on the dashboard redirect.
 */
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { destroyE2eOrg } from "./fixtures/destroy-org";

process.env.DATABASE_URL = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;

const prisma = new PrismaClient();
const baseUrl = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";

const SHOP = "E2E Onboard Shop";
const SLUG = "e2e-onboard-shop";
const EMAIL = "e2e-onboarding-flow@example.invalid";
const PASSWORD = "Onboard123!";

// Onboarding stores the browser's timezone on the org. A zone eleven hours
// from East Africa Time means the two greetings checked below always fall in
// different parts of the day if either one ignores the org's timezone.
test.use({ timezoneId: "America/Los_Angeles" });

test.beforeAll(async () => {
  await destroyE2eOrg(prisma, SLUG).catch(() => undefined);
  await prisma.user.deleteMany({ where: { email: EMAIL } });
});

test("register → workspace → dashboard with no error page", async ({ page }) => {
  await page.goto(`${baseUrl}/register`);
  await page.locator('input[name="name"]').fill("E2E Onboarder");
  await page.locator('input[name="email"]').fill(EMAIL);
  await page.locator('input[name="password"]').first().fill(PASSWORD);
  await page.locator('input[name="confirmPassword"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();

  await page.waitForURL("**/onboarding**", { timeout: 30000 });

  // Step 1: business name.
  await page.locator('input[name="businessName"]').fill(SHOP);
  await page.getByRole("button", { name: /Next: Choose modules/ }).click();

  // Step 2: modules preselected (INVOICING + REPORTS) — continue.
  await page.getByRole("button", { name: /Next: Review plan/ }).click();

  // Step 3: launch.
  await page.getByRole("button", { name: /Launch my workspace/ }).click();
  await page.waitForURL("**/dashboard**", { timeout: 30000 });

  // The reported failure showed the global error page instead.
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  // The desktop greeting is the visible one at this viewport. The mobile home
  // screen renders its own (hidden by CSS); both must name the same time of
  // day, which they did not when the mobile one was fixed to East Africa Time
  // and the desktop one followed the org's timezone.
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
  const greetings = await page.getByText(/Good (morning|afternoon|evening)/).allTextContents();
  const timesOfDay = new Set(greetings.map((g) => g.match(/Good (morning|afternoon|evening)/)?.[1]));
  expect(timesOfDay.size, `greetings disagree: ${greetings.join(" | ")}`).toBe(1);

  // Workspace fully provisioned.
  const org = await prisma.organization.findUniqueOrThrow({ where: { slug: SLUG } });
  const user = await prisma.user.findUniqueOrThrow({ where: { email: EMAIL } });
  expect(user.orgId).toBe(org.id);
  expect(user.role).toBe("ADMIN");
  await expect
    .poll(async () => prisma.documentBrandingSettings.count({ where: { orgId: org.id } }))
    .toBe(1);
  expect(await prisma.orgModuleGrant.count({ where: { orgId: org.id } })).toBeGreaterThan(0);

  // Picking Invoicing at sign-up starts the 30-day trial.
  expect(org).toMatchObject({ plan: "STANDARD", billingStatus: "TRIALING" });
  expect(Math.round((org.trialEndsAt!.getTime() - Date.now()) / 86_400_000)).toBe(30);

  // On the free plan it keeps Invoicing, with ten quotations and invoices a month.
  const shot = (name: string) => (process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/free-${name}.png` }) : null);
  await page.goto(`${baseUrl}/settings/billing`);
  await page.getByRole("button", { name: "Move to the free plan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Move to the free plan" }).click();
  await expect.poll(async () => (await prisma.organization.findUniqueOrThrow({ where: { slug: SLUG } })).plan).toBe("STARTER");
  await page.goto(`${baseUrl}/settings/billing`);
  await expect(page.getByText("0 / 10")).toBeVisible();
  await shot("billing");

  const quotation = (name: string) =>
    page.request.post(`${baseUrl}/api/quotations`, {
      data: { newClient: { fullName: name, phone: "0700000009" }, items: [{ description: "Printing", quantity: 1, unitPrice: 5000, discount: 0 }] },
    });
  const first = await quotation("First Client");
  expect(first.status()).toBe(201);
  const { href } = await first.json();
  await page.goto(`${baseUrl}${href}`);
  await expect(page).toHaveURL(/\/documents\/quotations\//);
  await expect(page.getByText("First Client").first()).toBeVisible();

  for (let n = 2; n <= 10; n += 1) expect((await quotation("First Client")).status()).toBe(201);
  const refused = await quotation("First Client");
  expect(refused.status()).toBe(400);
  expect((await refused.json()).error).toContain("10 quotations and invoices a month");

  for (const [name, width] of [["desktop", 1280], ["phone", 390]] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${baseUrl}/documents/quotations`);
    await expect(page.getByText("10 of 10 quotations and invoices used this month.")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(`quotations-${name}`);
  }
});

test.afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: EMAIL } });
  await destroyE2eOrg(prisma, SLUG);
});
