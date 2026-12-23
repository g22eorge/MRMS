/**
 * E2E: a job in every trade, as its staff see it.
 *
 * Until December 2026 no browser test opened a job in any trade but repair,
 * so a trade could show repair words, fail to move, or crash, and every check
 * passed. Each trade here gets its own business and one job at its first
 * stage; the job opens, shows the trade's stage, and moves to the next one.
 * Garage adds the stage checklist and the claim pack; a business's own stage
 * checklist (Settings > Job stages) shows on the job and saves its ticks.
 */
import { expect, test, type Cookie, type Page } from "@playwright/test";
import { OrgModule, PrismaClient, type JobStatus } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";

import { TRADE_TEMPLATES, type TradeTemplate } from "../../lib/trades/templates";
import { destroyE2eOrg } from "./fixtures/destroy-org";
import { e2eMainBranch } from "./fixtures/main-branch";

process.env.DATABASE_URL = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;

const prisma = new PrismaClient();
const baseUrl = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";
const password = process.env.E2E_PASSWORD ?? "Convert123!";
const CRASHED = /Could not load this job|We could not load this screen|Something went wrong/i;

const TRADES = TRADE_TEMPLATES.filter((t) => t.key !== "repair" && t.stages.length > 1);
const slugFor = (key: string) => `e2e-trade-${key}`;
const OWN_CHECK = "Measured twice";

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
  }
  return cookie;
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
  expect(response?.ok, `sign in as ${email}`).toBeTruthy();
  await page.context().addCookies(response!.headers.getSetCookie().map((e) => parseSetCookie(e, origin)));
}

/** A business in this trade with one admin, one client and one job at the stage given. */
async function tradeBusiness(trade: TradeTemplate, stageKey: string, slug = slugFor(trade.key)) {
  await destroyE2eOrg(prisma, slug);
  const org = await prisma.organization.create({
    data: { slug, name: `E2E ${trade.name}`, tradeKey: trade.key, billingStatus: "ACTIVE", plan: "GROWTH", baseCurrency: "UGX", supportedCurrencies: "UGX" },
  });
  await prisma.orgModuleGrant.createMany({ data: Object.values(OrgModule).map((module) => ({ orgId: org.id, module })) });
  const branchId = await e2eMainBranch(prisma, org.id);
  const email = `${slug}-admin@example.invalid`;
  const user = await prisma.user.upsert({
    where: { email },
    update: { orgId: org.id, role: "ADMIN", isActive: true, emailVerified: true },
    create: { orgId: org.id, name: `${trade.name} owner`, email, role: "ADMIN", isActive: true, emailVerified: true },
  });
  const passwordHash = await hashPassword(password);
  await prisma.account.deleteMany({ where: { userId: user.id, providerId: "credential" } });
  await prisma.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
  const client = await prisma.client.create({ data: { orgId: org.id, fullName: `${trade.name} client`, phone: "+256700123456" } });
  const stage = trade.stages.find((s) => s.key === stageKey)!;
  const job = await prisma.job.create({
    data: {
      jobNumber: `E2E-${trade.key.toUpperCase()}-1`,
      orgId: org.id,
      branchId,
      clientId: client.id,
      createdById: user.id,
      deviceType: "OTHER",
      brand: `${trade.words.item} one`,
      model: "",
      issueDescription: `E2E ${trade.words.item}`,
      status: stage.phase as JobStatus,
      stageKey: stage.key,
    },
  });
  return { orgId: org.id, email, jobId: job.id };
}

test.afterAll(async () => {
  for (const trade of TRADES) await destroyE2eOrg(prisma, slugFor(trade.key));
  await destroyE2eOrg(prisma, "e2e-trade-own-checklist");
  await prisma.$disconnect();
});

for (const trade of TRADES) {
  test(`a ${trade.name} job opens at its first stage and moves to the next`, async ({ page }) => {
    const [first, second] = trade.stages;
    const { email, jobId } = await tradeBusiness(trade, first.key);
    const broken: string[] = [];
    page.on("pageerror", (error) => broken.push(error.message));
    await login(page, email);

    await page.goto(`/jobs/${jobId}`);
    const main = page.locator("main");
    await expect(main.getByRole("button", { name: /^History/ })).toBeVisible();
    await expect(main).not.toContainText(CRASHED);
    await expect(main).toContainText(first.label);
    // Repair's own words stay with repair (round 1, 2026-12-23).
    await expect(main).not.toContainText("Repair log");

    const move = main.getByRole("button", { name: `Move to ${second.label.toLowerCase()}` }).first();
    await expect(async () => {
      await move.click({ timeout: 2000 });
      await expect.poll(async () => (await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { stageKey: true } })).stageKey, { timeout: 4000 }).toBe(second.key);
    }, `${trade.name}: ${first.label} to ${second.label}`).toPass({ timeout: 20000 });
    await page.reload();
    await expect(main).toContainText(second.label);
    await expect(main).not.toContainText(CRASHED);

    await page.goto("/settings/stages");
    await expect(page.locator("main")).not.toContainText(CRASHED);
    for (const stage of trade.stages) await expect(page.locator(`main input[value="${stage.label}"]`).first()).toBeVisible();
    expect(broken).toEqual([]);
  });
}

test("a garage ticks its quality checklist and emails the claim pack form", async ({ page }) => {
  const garage = TRADE_TEMPLATES.find((t) => t.key === "garage")!;
  const { email, jobId } = await tradeBusiness(garage, "quality");
  await login(page, email);
  await page.goto(`/jobs/${jobId}`);
  const main = page.locator("main");
  await expect(main).toContainText("Quality check checklist");
  await main.getByRole("checkbox", { name: "Road tested" }).check();
  await expect
    .poll(async () => (await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { stageChecks: true } })).stageChecks)
    .toEqual({ quality: ["Road tested"] });
  await page.reload();
  await expect(main.getByRole("checkbox", { name: "Road tested" })).toBeChecked();

  await page.goto(`/jobs/${jobId}/claim-pack`);
  await expect(page.locator("main")).not.toContainText(CRASHED);
  await expect(page.getByRole("button", { name: /Email to insurer/ })).toBeVisible();
});

test("a business's own stage checklist shows on the job and in Settings", async ({ page }) => {
  const tailoring = TRADE_TEMPLATES.find((t) => t.key === "tailoring")!;
  const slug = "e2e-trade-own-checklist";
  const first = tailoring.stages[0];
  const { orgId, email, jobId } = await tradeBusiness(tailoring, first.key, slug);
  await prisma.orgJobStage.createMany({
    data: tailoring.stages.map((s, position) => ({
      orgId,
      key: s.key,
      label: s.label,
      clientLabel: s.clientLabel,
      phase: s.phase as JobStatus,
      position,
      checklist: position === 0 ? [OWN_CHECK] : undefined,
    })),
  });
  await login(page, email);
  await page.goto(`/jobs/${jobId}`);
  const main = page.locator("main");
  await main.getByRole("checkbox", { name: OWN_CHECK }).check();
  await expect
    .poll(async () => (await prisma.job.findUniqueOrThrow({ where: { id: jobId }, select: { stageChecks: true } })).stageChecks)
    .toEqual({ [first.key]: [OWN_CHECK] });

  await page.goto("/settings/stages");
  await expect(page.locator(`main input[value="${OWN_CHECK}"]`)).toBeVisible();
});
