/**
 * E2E: the pages a client opens from a message after a repair, with no sign-in.
 *
 * Each must say at once that the answer arrived. The rating and the complaint
 * follow-up used to save it and go on showing the empty form, which also hid
 * the Google review link from a happy client.
 */
import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { destroyE2eOrg } from "./fixtures/destroy-org";
import { e2eMainBranch } from "./fixtures/main-branch";

process.env.DATABASE_URL = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;

const prisma = new PrismaClient();
const ORG_SLUG = "e2e-feedback-pages";

function feedbackKey(kind: string, id: string) {
  return createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(`feedback:${kind}:${id}`).digest("base64url").slice(0, 22);
}

async function makeJob(jobNumber: string, brand: string, model: string) {
  const org = await prisma.organization.upsert({
    where: { slug: ORG_SLUG },
    update: {},
    create: { slug: ORG_SLUG, name: "E2E Feedback Shop", billingStatus: "ACTIVE", plan: "GROWTH", baseCurrency: "UGX", supportedCurrencies: "UGX" },
  });
  const user = await prisma.user.upsert({
    where: { email: "feedback-pages-admin@example.invalid" },
    update: { orgId: org.id },
    create: { orgId: org.id, name: "Feedback Admin", email: "feedback-pages-admin@example.invalid", role: "ADMIN", isActive: true, emailVerified: true },
  });
  const client = await prisma.client.upsert({
    where: { phone_orgId: { phone: "0700555123", orgId: org.id } },
    update: {},
    create: { orgId: org.id, fullName: "Feedback Client", phone: "0700555123" },
  });
  // No saved device: most jobs have none, and the page must still name it.
  return prisma.job.create({
    data: {
      orgId: org.id, branchId: await e2eMainBranch(prisma, org.id), clientId: client.id, jobNumber, brand, model,
      deviceType: "WINDOWS_PC", issueDescription: "Fan noise", status: "COMPLETED", completedAt: new Date(), createdById: user.id,
    },
  });
}

test.beforeEach(async () => {
  await destroyE2eOrg(prisma, ORG_SLUG);
  // These pages allow a few sends an hour from one address, and the count
  // outlives a run: without this, a second run within the hour is refused.
  await prisma.rateLimit.deleteMany({
    where: { OR: ["feedback:", "job-rating:", "complaint-outcome:"].map((prefix) => ({ key: { startsWith: prefix } })) },
  });
});

test.afterAll(async () => {
  await destroyE2eOrg(prisma, ORG_SLUG);
});

test("a rating is thanked at once, and a low one opens a complaint", async ({ page }) => {
  for (const { jobNumber, rating } of [{ jobNumber: "E2EFB/0001", rating: 5 }, { jobNumber: "E2EFB/0002", rating: 1 }]) {
    const job = await makeJob(jobNumber, "HP", "HP ENVY X360");
    await page.goto(`/feedback/rate?job=${jobNumber}&k=${feedbackKey("job-rating", job.id)}`);
    await expect(page.getByText(`Job ${jobNumber} · HP ENVY X360`)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.locator("label", { hasText: String(rating) }).click();
    await page.getByRole("button", { name: "Send my rating" }).click();
    await expect(page.getByText(`You rated job ${jobNumber} ${rating} out of 5.`)).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("button", { name: "Send my rating" })).toHaveCount(0);
    expect(await prisma.complaint.count({ where: { jobId: job.id } })).toBe(rating <= 2 ? 1 : 0);
  }
});

test("a job number alone names the shop, never the client or the device", async ({ page }) => {
  await makeJob("E2EFB/0004", "Dell", "XPS 13");
  await page.goto("/feedback?ref=E2EFB/0004");
  await expect(page.getByText("E2E Feedback Shop")).toBeVisible();
  const html = await page.content();
  for (const secret of ["XPS 13", "Feedback Client", "0700555123"]) expect(html).not.toContain(secret);
});

test("a wrong job number keeps what the client typed; the right one is sent and settled", async ({ page }) => {
  const job = await makeJob("E2EFB/0003", "Dell", "XPS 13");
  // A phone, where the button is well below the message.
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/feedback");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Job number").fill("E2EFB/9999");
  await page.getByLabel("Full name").fill("Feedback Client");
  await page.getByLabel("Phone number").fill("0700555123");
  await page.getByLabel("What it is about").selectOption("REPAIR_DELAY");
  await page.getByLabel("Your complaint").fill("The fan is still loud.");
  await page.getByRole("button", { name: "Submit Complaint" }).click();

  await expect(page.getByText("Job number not found")).toBeInViewport({ timeout: 15000 });
  await expect(page.getByLabel("Full name")).toHaveValue("Feedback Client");
  await expect(page.getByLabel("Phone number")).toHaveValue("0700555123");
  await expect(page.getByLabel("What it is about")).toHaveValue("REPAIR_DELAY");
  await expect(page.getByLabel("Your complaint")).toHaveValue("The fan is still loud.");
  expect(page.url()).not.toContain("0700555123");

  await page.getByLabel("Job number").fill("E2EFB/0003");
  await page.getByRole("button", { name: "Submit Complaint" }).click();
  await expect(page.getByText("Complaint Received")).toBeVisible({ timeout: 15000 });
  const complaint = await prisma.complaint.findFirstOrThrow({ where: { jobId: job.id } });
  expect(complaint).toMatchObject({ category: "REPAIR_DELAY", description: "The fan is still loud." });

  await prisma.complaint.update({ where: { id: complaint.id }, data: { status: "RESOLVED", resolution: "Fan replaced." } });
  await page.goto(`/feedback/outcome?c=${complaint.complaintNumber}&k=${feedbackKey("complaint-outcome", complaint.id)}`);
  await page.waitForLoadState("networkidle");
  await page.locator("label", { hasText: "5" }).click();
  await page.getByRole("button", { name: "Send my answer" }).click();
  await expect(page.getByText(`Complaint ${complaint.complaintNumber} is settled.`)).toBeVisible({ timeout: 15000 });
});
