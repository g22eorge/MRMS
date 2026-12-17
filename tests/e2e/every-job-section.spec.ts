/**
 * E2E: every section of a job opens, for everyone who may open a job.
 *
 * History failed on every job for six weeks, and every check passed, because
 * the tests opened jobs but pressed none of their sections.
 */
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { signInAs } from "./fixtures/sign-in";

process.env.DATABASE_URL = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;

const prisma = new PrismaClient();
const baseUrl = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";
const CRASHED = /Could not load this job|We could not load this screen|Something went wrong/i;

/** A job at each stage, with a photo on one, that this person may open. */
async function jobsFor(email: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const own = user.role.startsWith("TECHNICIAN") ? { assignedToId: user.id } : {};
  const jobs = await prisma.job.findMany({ where: { orgId: user.orgId!, ...own }, distinct: ["status"], orderBy: { id: "desc" }, select: { id: true, orgId: true }, take: 4 });
  expect(jobs.length, `${email} has a job to open`).toBeGreaterThan(0);
  await prisma.photo.create({ data: { jobId: jobs[0].id, orgId: jobs[0].orgId!, url: "jobs/e2e/section.png", label: "before", visibility: "CLIENT", mimeType: "image/png" } });
  return jobs;
}

test.afterAll(async () => {
  await prisma.photo.deleteMany({ where: { url: "jobs/e2e/section.png" } });
});

const SECTIONS = ["Work", "Money", "Photos", "Messages", "History", "Assessment"];
const NO_MESSAGES = SECTIONS.filter((name) => name !== "Messages");
for (const [role, seen] of [
  ["admin", SECTIONS], ["manager", NO_MESSAGES], ["ops", SECTIONS], ["frontdesk", ["Work", "Photos", "Messages", "History"]],
  ["sales", ["Work", "Photos", "History"]], ["finance", ["Work", "Money", "History"]], ["tech1", ["Work", "Photos", "History"]], ["exttech", []],
] as const) {
  test(`every section of a job opens for ${role}`, async ({ browser }) => {
    test.setTimeout(5 * 60_000);
    const context = await browser.newContext({ baseURL: baseUrl });
    await signInAs(context.request, role);
    const page = await context.newPage();
    const broken: string[] = [];
    page.on("pageerror", (error) => broken.push(error.message));

    for (const job of await jobsFor(`${role}@eagle.test`)) {
      await page.goto(`/jobs/${job.id}`);
      const tab = (name: string) => page.locator("main").getByRole("button", { name: new RegExp(`^${name}( \\(\\d+\\)|\\d+)?$`) });
      // An external technician gets a one-page brief, with no sections.
      await expect(seen.length ? tab("History") : page.getByRole("heading", { name: "Your diagnosis" })).toBeVisible();
      for (const name of SECTIONS) {
        if ((await tab(name).count()) === 0) {
          expect(seen, `${name} is missing for ${role}`).not.toContain(name);
          continue;
        }
        // The first press can land before the page is ready to answer it.
        await expect(async () => {
          await tab(name).click({ timeout: 2000 });
          await expect(tab(name)).toHaveClass(/after:bg/, { timeout: 1000 });
        }, `${name} on ${job.id} for ${role}`).toPass({ timeout: 15000 });
        await expect(page.locator("main")).not.toContainText(CRASHED);
      }
    }
    expect(broken).toEqual([]);
    await context.close();
  });
}

test("a section that crashes is written down for the console", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: baseUrl });
  await signInAs(context.request, "admin");
  const page = await context.newPage();
  const [job] = await jobsFor("admin@eagle.test");
  const message = "e2e section crash";
  await prisma.errorEvent.deleteMany({ where: { message } });
  await page.goto(`/jobs/${job.id}`);
  const history = page.locator("main").getByRole("button", { name: /^History/ });
  await page.waitForLoadState("networkidle");
  // Breaks the page the way a missing list does, just long enough for one press.
  await page.evaluate((text) => {
    const map = Array.prototype.map;
    Array.prototype.map = function () { throw new Error(text); };
    setTimeout(() => { Array.prototype.map = map; document.body.dataset.mended = "yes"; }, 400);
    [...document.querySelectorAll<HTMLButtonElement>("main button")].find((b) => b.textContent?.startsWith("History"))?.click();
  }, message);
  await expect(page.getByText("Could not load this job")).toBeVisible();
  await expect.poll(() => prisma.errorEvent.findFirst({ where: { message }, select: { route: true, kind: true } })).toEqual({ route: "/jobs/[id]", kind: "browser" });

  // Retry brings the job back.
  await page.waitForFunction(() => document.body.dataset.mended === "yes");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(history).toBeVisible();
  await prisma.errorEvent.deleteMany({ where: { message } });
  await context.close();
});
