/**
 * E2E: booking a device in, as the front desk does it on a phone, and adding a
 * client. Every refusal here was once let through, said too late, or not seen.
 */
import { expect, test, type Cookie, type Page } from "@playwright/test";
import { OrgModule, PrismaClient } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";
import { destroyE2eOrg } from "./fixtures/destroy-org";
import { e2eMainBranch } from "./fixtures/main-branch";

process.env.DATABASE_URL = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;

const prisma = new PrismaClient();
const baseUrl = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";
const password = process.env.E2E_PASSWORD ?? "Convert123!";

const ORG_SLUG = "e2e-job-intake";

function parseSetCookie(setCookie: string, origin: URL): Cookie {
  const [nameValue, ...attributes] = setCookie.split(";").map((v) => v.trim());
  const [name, ...valueParts] = nameValue.split("=");
  const cookie: Cookie = { name, value: valueParts.join("="), domain: origin.hostname, path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" };
  for (const attribute of attributes) {
    const [keyRaw, ...rawValue] = attribute.split("=");
    const key = keyRaw.toLowerCase();
    const value = rawValue.join("=");
    if (key === "path" && value) cookie.path = value;
    if (key === "domain" && value) cookie.domain = value;
    if (key === "httponly") cookie.httpOnly = true;
    if (key === "secure") cookie.secure = true;
    if (key === "samesite" && (value === "Lax" || value === "Strict" || value === "None")) cookie.sameSite = value;
    if (key === "max-age" && value) {
      const seconds = Number(value);
      if (Number.isFinite(seconds)) cookie.expires = Math.floor(Date.now() / 1000) + seconds;
    }
  }
  return cookie;
}

async function ensureAccount(userId: string) {
  const passwordHash = await hashPassword(password);
  const existing = await prisma.account.findFirst({ where: { userId, providerId: "credential" }, select: { id: true } });
  if (existing) {
    await prisma.account.update({ where: { id: existing.id }, data: { password: passwordHash } });
    return;
  }
  await prisma.account.create({ data: { userId, accountId: userId, providerId: "credential", password: passwordHash } });
}

async function login(page: Page, email: string) {
  const origin = new URL(baseUrl);
  let response: Response | null = null;
  for (let attempt = 1; attempt <= 15; attempt += 1) {
    response = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", origin: baseUrl },
      body: JSON.stringify({ email, password, callbackURL: "/dashboard" }),
    });
    if (response.ok) break;
    await new Promise((r) => setTimeout(r, response?.status === 429 ? 2000 : 350));
  }
  expect(response?.ok, "Login failed").toBeTruthy();
  await page.context().addCookies(response!.headers.getSetCookie().map((e) => parseSetCookie(e, origin)));
}

test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });

const PNG = { name: "front.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") };
let orgId = "";
let adminEmail = "";

test.beforeAll(async () => {
  await destroyE2eOrg(prisma, ORG_SLUG);
  const org = await prisma.organization.create({ data: { slug: ORG_SLUG, name: "E2E Job Intake", billingStatus: "ACTIVE", plan: "GROWTH", baseCurrency: "UGX", supportedCurrencies: "UGX" } });
  orgId = org.id;
  await prisma.orgModuleGrant.createMany({ data: Object.values(OrgModule).map((module) => ({ orgId, module })) });
  await e2eMainBranch(prisma, orgId);
  for (const role of ["ADMIN", "FRONT_DESK", "SALES", "FINANCE"] as const) {
    const email = `job-intake-${role.toLowerCase()}@example.invalid`;
    const user = await prisma.user.upsert({
      where: { email },
      update: { orgId, role, isActive: true, emailVerified: true },
      create: { orgId, name: `Intake ${role}`, email, role, isActive: true, emailVerified: true },
    });
    await ensureAccount(user.id);
    if (role === "ADMIN") adminEmail = email;
  }
  await prisma.client.createMany({
    data: [
      { orgId, fullName: "Jane Original", phone: "+256700111222", email: "jane@example.invalid" },
      { orgId, fullName: "Old Record", phone: "07000" },
    ],
  });
});

const next = (page: Page) => page.getByRole("button", { name: "Next", exact: true });
const box = (page: Page, label: string, kind = "input") => page.locator(`main label:has-text("${label}") ${kind}`).first();

async function start(page: Page, name: string, phone: string) {
  await page.goto("/jobs/new");
  await page.waitForLoadState("networkidle");
  await box(page, "Full name").fill(name);
  await box(page, "Phone").fill(phone);
}

async function device(page: Page) {
  await box(page, "Device type", "select").selectOption("WINDOWS_PC");
  await box(page, "Brand").fill("HP");
  await box(page, "Model").fill("Envy");
  await next(page).tap();
}

async function create(page: Page) {
  await next(page).tap();
  await page.getByRole("button", { name: "Create job" }).tap();
}

const clientNamed = (fullName: string) => prisma.client.findFirst({ where: { orgId, fullName } });

test("one tap on Next while typing moves on, and the photos are saved with the job", async ({ page }) => {
  await login(page, "job-intake-front_desk@example.invalid");
  const sent: string[] = [];
  await page.route("**/api/upload", async (route) => {
    sent.push((route.request().postDataBuffer() ?? Buffer.from("")).toString("latin1"));
    await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  });
  await start(page, "Photo Person", "0700333444");
  await next(page).tap();
  await expect(page.getByText("Add another device")).toBeVisible();
  await device(page);
  await box(page, "The problem", "textarea").fill("Fan is loud");
  await page.locator('input[type="file"]').setInputFiles(PNG);
  // Leaving the step and coming back keeps them.
  await next(page).tap();
  await expect(page.getByText("Photos: 1")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).last().tap();
  await expect(page.getByText("front.png")).toBeVisible();
  const right = await page.getByRole("button", { name: "Remove front.png" }).evaluate((el) => el.closest("section")!.scrollWidth - el.closest("section")!.clientWidth);
  expect(right).toBeLessThanOrEqual(0);
  await create(page);
  await page.waitForURL(/\/jobs\/(?!new)/);
  const job = await prisma.job.findFirstOrThrow({ where: { orgId, client: { fullName: "Photo Person" } } });
  expect(sent).toHaveLength(1);
  // Sent shrunk, as a JPEG (lib/photos/shrink), not as the file picked.
  expect(sent[0]).toContain('filename="photo.jpg"');
  expect(sent[0]).toContain(job.id);

  // And they are seen on the job, in a section of their own. History, where
  // they were, failed on every job for six weeks: the page had stopped loading
  // the photos it shows.
  const section = (name: string) => page.getByRole("main").getByRole("button", { name, exact: true });
  await page.goto(`/jobs/${job.id}`);
  await page.waitForLoadState("networkidle");
  await section("Photos").tap();
  await expect(page.getByText("No photos yet.")).toBeVisible();
  await expect(page.getByLabel("When it was taken").locator("option")).toHaveText(["Before"]);
  const photo = await prisma.photo.create({ data: { orgId, jobId: job.id, url: "e2e", label: "before" } });
  await page.goto(`/jobs/${job.id}?tab=photos`);
  await expect(page.locator(`img[alt="before"][src="/api/photos/${photo.id}"]`)).toBeVisible();
  // A client's unread reply is marked on Messages: the mark must be on a
  // small phone's screen without sliding the row along.
  await prisma.inboundMessage.create({ data: { orgId, jobId: job.id, wamid: `e2e-${job.id}`, from: "+256700333444", body: "Is it ready?", timestamp: new Date() } });
  await page.setViewportSize({ width: 360, height: 664 });
  await page.goto(`/jobs/${job.id}?tab=photos`);
  await page.waitForLoadState("networkidle");
  await section("Messages 1").scrollIntoViewIfNeeded();
  expect(await section("Messages 1").evaluate((el) => el.parentElement!.scrollLeft)).toBe(0);
  await expect(section("Messages 1")).toBeInViewport({ ratio: 1 });
  for (const name of ["Work", "Money", "Messages 1", "History"]) {
    await section(name).tap();
    await expect(page.getByText("Could not load this job")).toBeHidden();
  }
  await expect(page.getByText("Activity log")).toBeVisible();

  // The front desk may add photos to the job it has just booked in, and only
  // "before" ones. Storage is off here, so being allowed shows as that refusal.
  await page.unroute("**/api/upload");
  const upload = (label: string) => page.request.post("/api/upload", { multipart: { jobId: job.id, label, files: PNG } });
  const before = await upload("before");
  expect(before.status()).toBe(400);
  expect((await before.json()).error).toContain("storage");
  expect((await upload("after")).status()).toBe(403);
  await prisma.auditLog.deleteMany({ where: { jobId: job.id, action: "JOB_CREATED" } });
  expect((await upload("before")).status()).toBe(403);
  // Nobody is offered a button that would refuse them.
  await page.goto(`/jobs/${job.id}?tab=photos`);
  await expect(page.locator(`img[alt="before"][src="/api/photos/${photo.id}"]`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload", exact: true })).toHaveCount(0);
});

test("sales see a job's photos, and finance is not shown the section", async ({ page }) => {
  const photo = await prisma.photo.findFirstOrThrow({ where: { orgId } });
  const open = () => page.goto(`/jobs/${photo.jobId}?tab=photos`);
  await login(page, "job-intake-sales@example.invalid");
  await open();
  await expect(page.locator(`img[alt="before"][src="/api/photos/${photo.id}"]`)).toBeVisible();
  // Allowed, so the answer is that this made-up file is not in storage.
  expect((await page.request.get(`/api/photos/${photo.id}`)).status()).toBe(404);
  await expect(page.getByRole("button", { name: "Upload", exact: true })).toHaveCount(0);

  await page.context().clearCookies();
  await login(page, "job-intake-finance@example.invalid");
  await open();
  const sections = page.getByRole("main");
  await expect(sections.getByRole("button", { name: "History", exact: true })).toBeVisible();
  await expect(sections.getByRole("button", { name: /^Photos/ })).toHaveCount(0);
  await expect(page.locator('img[src^="/api/photos/"]')).toHaveCount(0);
  expect((await page.request.get(`/api/photos/${photo.id}`)).status()).toBe(403);
});

test("a photo that cannot be saved is said, and the job still stands", async ({ page }) => {
  await login(page, adminEmail);
  await page.route("**/api/upload", (route) => route.fulfill({ status: 400, contentType: "application/json", body: '{"error":"That file is not a valid image."}' }));
  await start(page, "Lost Photo", "0700333445");
  await next(page).tap();
  await device(page);
  await box(page, "The problem", "textarea").fill("Fan is loud");
  await page.locator('input[type="file"]').setInputFiles(PNG);
  await create(page);
  await page.waitForURL(/\/jobs\/(?!new)/);
  await expect(page.getByText("Job created, but 1 of 1 photo not saved. That file is not a valid image.")).toBeVisible();
});

test("a number that belongs to someone else never renames them unasked", async ({ page }) => {
  await login(page, adminEmail);
  await start(page, "Peter Different", "0700 111 222");
  await next(page).tap();
  const question = page.getByText("This number belongs to Jane Original");
  await expect(question).toBeInViewport();
  await expect(page.getByText("Add another device")).toBeHidden();

  // Picked, the client on record is shown, not opened for editing.
  await page.getByRole("button", { name: "Jane Original", exact: true }).tap();
  await expect(page.locator("main dd").filter({ hasText: "Jane Original" })).toBeVisible();
  await expect(box(page, "Full name")).toBeHidden();
  await expect(question).toBeHidden();

  await page.getByRole("button", { name: "Change", exact: true }).tap();
  await box(page, "Full name").fill("Jane Married");
  await box(page, "Phone").fill("0700 111 222");
  await next(page).tap();
  await expect(question).toBeVisible();
  expect((await clientNamed("Jane Original"))?.phone).toBe("+256700111222");
  await page.getByRole("button", { name: "Same client, change the name" }).tap();
  await next(page).tap();
  await device(page);
  await box(page, "The problem", "textarea").fill("Fan is loud");
  await create(page);
  await page.waitForURL(/\/jobs\/(?!new)/);
  expect((await clientNamed("Jane Married"))?.phone).toBe("+256700111222");
  await prisma.client.updateMany({ where: { orgId, fullName: "Jane Married" }, data: { fullName: "Jane Original" } });
});

test("what is wrong is said on its own step, where it can be seen", async ({ page }) => {
  await login(page, adminEmail);
  await start(page, "Wrong Person", "9754006344");
  await box(page, "Email").fill("not-an-email");
  await next(page).tap();
  await expect(page.getByText("That phone number does not look right")).toBeInViewport();
  await expect(page.getByText("That email address does not look right")).toBeVisible();
  await box(page, "Phone").fill("0700333446");
  await box(page, "Email").fill("");
  await next(page).tap();
  await expect(page.getByText("Add another device")).toBeVisible();

  await next(page).tap();
  await expect(page.getByText("Device type is required")).toBeInViewport();
  await device(page);
  await box(page, "The problem", "textarea").fill("Bad");
  await box(page, "Received on").fill("2099-01-01T09:00");
  await next(page).tap();
  await expect(page.getByText("Say a little more about the problem.")).toBeInViewport();
  await expect(page.getByText("That date is in the future. Check it.")).toBeVisible();
  // A year typed with a digit too many is no date, and once froze the form.
  await box(page, "Received on").fill("20266-01-01T09:00");
  await next(page).tap();
  await expect(page.getByText("That date does not look right. Check it.")).toBeVisible();
  expect(await clientNamed("Wrong Person")).toBeNull();

  // An old record's number cannot be dialled, and its client still comes back.
  await start(page, "Old Record", "07000");
  await next(page).tap();
  await expect(page.getByText("Add another device")).toBeVisible();
});

test("a repair started from a client is booked to that client", async ({ page }) => {
  await login(page, adminEmail);
  // One number kept twice, in two spellings, as a few old records are.
  await prisma.client.create({ data: { orgId, fullName: "Older Twin", phone: "+256700999888" } });
  const picked = await prisma.client.create({ data: { orgId, fullName: "Picked Twin", phone: "0700999888", email: "broken-address" } });
  await page.goto(`/jobs/new?clientId=${picked.id}`);
  await page.waitForLoadState("networkidle");
  // Its saved address is wrong, and it does not hold the booking up: intake
  // shows a client on record, it does not edit them.
  await box(page, "Device type", "select").selectOption("WINDOWS_PC");
  await box(page, "Brand").fill("HP");
  await box(page, "Model").fill("Envy");

  await page.getByRole("button", { name: "Add another device" }).tap();
  const serial = page.locator('main label:has-text("Serial number or IMEI") input');
  await page.locator('main label:has-text("Device type") select').nth(1).selectOption("MAC");
  await page.locator('main label:has-text("Brand") input').nth(1).fill("Apple");
  await page.locator('main label:has-text("Model") input').nth(1).fill("Air");
  await serial.nth(0).fill("SAME-1");
  await serial.nth(1).fill("same-1");
  await next(page).tap();
  await expect(page.getByText("Another device here has this serial number.")).toBeInViewport();
  await serial.nth(1).fill("OTHER-2");
  await next(page).tap();
  for (const i of [0, 1]) await page.locator('main label:has-text("The problem") textarea').nth(i).fill("Fan is loud");
  await create(page);
  await page.waitForURL(/\/jobs$/);
  expect(await prisma.job.count({ where: { orgId, clientId: picked.id } })).toBe(2);
});

test("a refused new client keeps what was typed", async ({ page }) => {
  await login(page, adminEmail);
  await page.goto("/clients");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "New client" }).filter({ visible: true }).first().tap();
  const form = page.locator('form:has(button:has-text("Save client"))');
  await form.locator('[name="fullName"]').fill("Second Person");
  await form.locator('[name="phone"]').fill("0700 111 222");
  await form.locator('[name="organization"]').fill("Second Ltd");
  await form.getByRole("button", { name: "Save client" }).tap();
  await expect(form.getByRole("alert")).toContainText("A client with this phone number already exists.");
  await expect(form.getByRole("link", { name: "Open Jane Original" })).toBeVisible();
  await expect(form.locator('[name="fullName"]')).toHaveValue("Second Person");
  await expect(form.locator('[name="organization"]')).toHaveValue("Second Ltd");
  await form.locator('[name="phone"]').fill("9754006344");
  await form.getByRole("button", { name: "Save client" }).tap();
  await expect(form.getByRole("alert")).toContainText("That phone number does not look right");
  await form.locator('[name="phone"]').fill("0700333447");
  await form.getByRole("button", { name: "Save client" }).tap();
  await expect.poll(async () => (await clientNamed("Second Person"))?.phone).toBe("+256700333447");
});

test.afterAll(async () => {
  await destroyE2eOrg(prisma, ORG_SLUG);
  await prisma.$disconnect();
});
