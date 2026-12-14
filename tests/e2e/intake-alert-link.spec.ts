/**
 * E2E: the link in a repair request alert email. Opened by someone who is not
 * signed in, it leads through sign-in to that request, already open.
 */
import { expect, test, type Page } from "@playwright/test";
import { OrgModule, PrismaClient } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";
import { destroyE2eOrg } from "./fixtures/destroy-org";
import { e2eMainBranch } from "./fixtures/main-branch";

process.env.DATABASE_URL = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;

const prisma = new PrismaClient();
const password = process.env.E2E_PASSWORD ?? "Convert123!";

const ORG_SLUG = "e2e-intake-link";

async function ensureAccount(userId: string) {
  const passwordHash = await hashPassword(password);
  const existing = await prisma.account.findFirst({ where: { userId, providerId: "credential" }, select: { id: true } });
  if (existing) {
    await prisma.account.update({ where: { id: existing.id }, data: { password: passwordHash } });
    return;
  }
  await prisma.account.create({ data: { userId, accountId: userId, providerId: "credential", password: passwordHash } });
}

async function business(slug: string) {
  await destroyE2eOrg(prisma, slug);
  const org = await prisma.organization.create({ data: { slug, name: slug, billingStatus: "ACTIVE", plan: "GROWTH", baseCurrency: "UGX", supportedCurrencies: "UGX" } });
  await prisma.orgModuleGrant.createMany({ data: Object.values(OrgModule).map((module) => ({ orgId: org.id, module })) });
  return org;
}

const request = async (orgId: string, requestNumber: string, customerName: string) =>
  prisma.repairRequest.create({
    data: { orgId, branchId: await e2eMainBranch(prisma, orgId), requestNumber, customerName, phone: "+256700555666", deviceType: "WINDOWS_PC", brand: "HP", problemDescription: "Fan is loud", handoverMethod: "SELF_DROPOFF" },
  });

async function signIn(page: Page, email: string) {
  await page.waitForURL(/\/login/);
  await page.waitForLoadState("networkidle");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator("#password").press("Enter");
}

test("an alert's link leads through sign-in to its own request", async ({ page }) => {
  const org = await business(ORG_SLUG);
  const other = await business(`${ORG_SLUG}-other`);
  const email = "intake-link-admin@example.invalid";
  const user = await prisma.user.upsert({
    where: { email },
    update: { orgId: org.id, role: "ADMIN", isActive: true, emailVerified: true },
    create: { orgId: org.id, name: "Intake Link Admin", email, role: "ADMIN", isActive: true, emailVerified: true },
  });
  await ensureAccount(user.id);
  const mine = await request(org.id, "E2E-LINK-1", "Linked Person");
  await request(org.id, "E2E-LINK-2", "Another Person");
  const theirs = await request(other.id, "E2E-LINK-3", "Hidden Person");

  await page.goto(`/intake/${mine.id}`);
  await signIn(page, email);
  await page.waitForURL(/\/intake\?request=/, { timeout: 30000 });
  await expect(page.getByRole("heading", { name: "E2E-LINK-1" })).toBeVisible();

  // A sign-in that has ended leaves its cookie behind. Same way back.
  await page.context().clearCookies();
  await page.context().addCookies([{ name: "better-auth.session_token", value: "ended", url: new URL(page.url()).origin }]);
  await page.goto(`/intake/${mine.id}`);
  await signIn(page, email);
  await page.waitForURL(/\/intake\?request=/, { timeout: 30000 });
  await expect(page.getByRole("heading", { name: "E2E-LINK-1" })).toBeVisible();

  // Another business's request: the queue opens, and nothing of theirs is sent.
  await page.goto(`/intake/${theirs.id}`);
  await expect(page.getByText("Another Person").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: /E2E-LINK/ })).toHaveCount(0);
  expect(await page.content()).not.toContain("Hidden Person");
});

test("a converted request can be deleted once its job is gone, and not before", async ({ page }) => {
  const org = await business(`${ORG_SLUG}-gone`);
  const email = "intake-gone-admin@example.invalid";
  const user = await prisma.user.upsert({
    where: { email },
    update: { orgId: org.id, role: "ADMIN", isActive: true, emailVerified: true },
    create: { orgId: org.id, name: "Intake Gone Admin", email, role: "ADMIN", isActive: true, emailVerified: true },
  });
  await ensureAccount(user.id);
  const branchId = await e2eMainBranch(prisma, org.id);
  const client = await prisma.client.create({ data: { orgId: org.id, fullName: "Gone Person", phone: "+256700555666" } });
  const job = await prisma.job.create({
    data: { orgId: org.id, branchId, jobNumber: "E2E-GONE-JOB", clientId: client.id, createdById: user.id, deviceType: "WINDOWS_PC", brand: "HP", model: "", issueDescription: "x" },
  });
  const kept = await request(org.id, "E2E-GONE-1", "Kept Person");
  const gone = await request(org.id, "E2E-GONE-2", "Gone Person");
  await prisma.repairRequest.update({ where: { id: kept.id }, data: { requestStatus: "CONVERTED_TO_JOB", linkedJobId: job.id } });
  await prisma.repairRequest.update({ where: { id: gone.id }, data: { requestStatus: "CONVERTED_TO_JOB", linkedJobId: "a-deleted-job" } });
  const queued = await prisma.outboundMessage.create({
    data: { orgId: org.id, repairRequestId: gone.id, channel: "WHATSAPP", type: "REPAIR_REQUEST_CONFIRMATION", to: "+256700555666", body: "x", status: "FAILED", nextAttemptAt: new Date("2099-01-01") },
  });

  async function removeOpen() {
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).last().click();
  }

  await page.goto(`/intake/${kept.id}`);
  await signIn(page, email);
  await expect(page.getByRole("link", { name: "Open job", exact: true })).toBeVisible({ timeout: 30000 });
  await removeOpen();
  await expect(page.getByText("This request became a job. Delete the job first.")).toBeVisible();
  expect(await prisma.repairRequest.count({ where: { id: kept.id } })).toBe(1);

  await page.goto(`/intake/${gone.id}`);
  await expect(page.getByText("Its job has been deleted.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open job", exact: true })).toHaveCount(0);

  // Its details can still be edited.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Model").fill("EliteBook");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Request updated")).toBeVisible();
  await expect(page.getByText("Its job has been deleted.")).toBeVisible();

  await removeOpen();
  await expect(page.getByText("Request deleted")).toBeVisible();
  expect(await prisma.repairRequest.count({ where: { id: gone.id } })).toBe(0);
  expect(await prisma.outboundMessage.findUnique({ where: { id: queued.id }, select: { status: true, lastError: true } })).toEqual({ status: "DEAD", lastError: "Request deleted" });
});

test.afterAll(async () => {
  await destroyE2eOrg(prisma, ORG_SLUG);
  await destroyE2eOrg(prisma, `${ORG_SLUG}-other`);
  await destroyE2eOrg(prisma, `${ORG_SLUG}-gone`);
  await prisma.$disconnect();
});
