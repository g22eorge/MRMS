import { expect, test, type Cookie, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { e2eMainBranch } from "./fixtures/main-branch";

process.env.DATABASE_URL = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;

const prisma = new PrismaClient();

const externalTechEmails = (process.env.E2E_EXTERNAL_TECH_EMAILS ?? "abdu@eagle.tech,ryan@eagle.tech,dan@eagle.tech")
  .split(",")
  .map((email) => email.trim())
  .filter(Boolean);
const password = process.env.E2E_PASSWORD ?? process.env.SEED_PASSWORD ?? "Admin123!";
const baseUrl = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";

const forbiddenKeys = [
  "client",
  "clientId",
  "clientBill",
  "externalTechBill",
  "finalCost",
  "createdBy",
  "issueDescription",
  "diagnosisNotes",
  "technicianNotes",
  "workDone",
  "partsReplaced",
] as const;

const forbiddenSeedValues = [
  "Amina Yusuf",
  "Bello Devices Ltd",
  "Chinwe Okafor",
  "Danjuma Musa",
  "08010020001",
  "08010020002",
  "amina@train.eagle",
  "Privacy Test Client",
  "Privacy Test Org",
  "08019990001",
  "privacy-test-client@example.invalid",
  "234567",
] as const;

function parseSetCookie(setCookie: string, origin: URL): Cookie {
  const [nameValue, ...attributes] = setCookie.split(";").map((value) => value.trim());
  const [name, ...valueParts] = nameValue.split("=");

  const cookie: Cookie = {
    name,
    value: valueParts.join("="),
    domain: origin.hostname,
    path: "/",
    expires: -1,
    httpOnly: false,
    secure: false,
    sameSite: "Lax",
  };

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

async function login(page: Page, email: string) {
  const origin = new URL(baseUrl);
  let response: Response | null = null;
  let failureNote = "";
  for (let attempt = 1; attempt <= 15; attempt += 1) {
    response = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        origin: baseUrl,
      },
      body: JSON.stringify({ email, password, callbackURL: "/jobs" }),
    });
    if (response.ok) break;
    failureNote = `status=${response.status} body=${(await response.clone().text()).slice(0, 240)}`;
    await new Promise((resolve) => setTimeout(resolve, response?.status === 429 ? 2000 : 350));
  }

  expect(response?.ok, failureNote).toBeTruthy();

  const cookies = response!.headers.getSetCookie().map((entry) => parseSetCookie(entry, origin));
  await page.context().addCookies(cookies);
}

async function ensureAssignedPrivacyJob(email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, orgId: true, branchId: true } });
  expect(user?.orgId, `Seeded external technician ${email} must have an org.`).toBeTruthy();

  const orgId = user!.orgId!;
  const client = await prisma.client.upsert({
    where: { phone_orgId: { phone: "08019990001", orgId } },
    update: {
      fullName: "Privacy Test Client",
      email: "privacy-test-client@example.invalid",
      organization: "Privacy Test Org",
    },
    create: {
      orgId,
      fullName: "Privacy Test Client",
      phone: "08019990001",
      email: "privacy-test-client@example.invalid",
      organization: "Privacy Test Org",
    },
  });

  // A job made in the app always carries a branch (ADR-012): the
  // technician's, so the branch limit lets them see it, else the main one.
  const branchId = user!.branchId ?? (await e2eMainBranch(prisma, orgId));
  const job = await prisma.job.upsert({
    where: { jobNumber: "E2E-PRIVACY-0001" },
    update: { orgId, branchId, clientId: client.id, assignedToId: user!.id, repairPath: "EXTERNAL" },
    create: {
      orgId,
      branchId,
      jobNumber: "E2E-PRIVACY-0001",
      status: "IN_REPAIR",
      repairPath: "EXTERNAL",
      clientId: client.id,
      createdById: user!.id,
      assignedToId: user!.id,
      deviceType: "PHONE_ANDROID",
      brand: "Samsung",
      model: "Galaxy Privacy Fixture",
      issueDescription: "Client described a sensitive issue that external technicians must not receive through APIs.",
      externalDiagnosis: "External-safe diagnosis summary.",
      externalTechBill: 123456,
      clientBill: 234567,
    },
  });

  const existingAudit = await prisma.auditLog.findFirst({
    where: { jobId: job.id, action: "JOB_CREATED" },
    select: { id: true },
  });
  if (!existingAudit) {
    await prisma.auditLog.create({
      data: {
        orgId,
        jobId: job.id,
        userId: user!.id,
        action: "JOB_CREATED",
        detail: JSON.stringify({ source: "e2e_external_privacy_fixture" }),
      },
    });
  }
}

function assertNoForbiddenData(payload: unknown) {
  const text = JSON.stringify(payload);
  for (const key of forbiddenKeys) {
    expect(text, `External technician payload leaked key: ${key}`).not.toContain(`"${key}"`);
  }
  for (const value of forbiddenSeedValues) {
    expect(text, `External technician payload leaked seed PII: ${value}`).not.toContain(value);
  }
}

async function fetchJobs(page: Page) {
  return page.evaluate(async () => {
    const response = await fetch("/api/jobs", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`GET /api/jobs failed: ${response.status}`);
    return response.json();
  });
}

test("external technician job APIs do not expose client PII or billing history", async ({ page }) => {
  let jobs: unknown[] = [];

  for (const email of externalTechEmails) {
    await ensureAssignedPrivacyJob(email);
    await page.context().clearCookies();
    await login(page, email);
    await page.goto("/jobs");
    jobs = await fetchJobs(page);
    if (Array.isArray(jobs) && jobs.length > 0) break;
  }

  expect(Array.isArray(jobs)).toBe(true);
  expect(jobs.length, "Seed data should assign at least one job to a seeded external technician.").toBeGreaterThan(0);
  assertNoForbiddenData(jobs);

  const firstJobId = (jobs[0] as { id?: string })?.id;
  expect(typeof firstJobId).toBe("string");

  const job = await page.evaluate(async (id) => {
    const response = await fetch(`/api/jobs/${id}`, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`GET /api/jobs/${id} failed: ${response.status}`);
    return response.json();
  }, firstJobId);

  assertNoForbiddenData(job);

  await page.goto(`/jobs/${firstJobId}`);
  await expect(page.getByRole("heading", { name: "Your diagnosis" })).toBeVisible();
  const html = await page.locator("body").innerText();
  for (const value of forbiddenSeedValues) {
    expect(html, `External technician page leaked: ${value}`).not.toContain(value);
  }

  for (const suffix of ["job-card", "quotation", "invoice"]) {
    const status = await page.evaluate(async ({ id, suffix }) => {
      const response = await fetch(`/api/jobs/${id}/${suffix}`, { headers: { accept: "application/pdf" } });
      return response.status;
    }, { id: firstJobId, suffix });
    expect(status, `External technician should not download ${suffix}`).toBe(403);
  }
});

// This spec seeds into the SEEDED org rather than a fixture org of its own,
// because its subject is what a real external technician sees. That makes its
// rows visible to every other spec, so they are removed by name rather than by
// dropping an org — the org here is not ours to delete.
test.afterAll(async () => {
  const job = await prisma.job.findUnique({ where: { jobNumber: "E2E-PRIVACY-0001" }, select: { id: true, orgId: true } });
  if (job) {
    await prisma.auditLog.deleteMany({ where: { jobId: job.id } });
    await prisma.job.delete({ where: { id: job.id } }).catch(() => undefined);
    await prisma.client
      .deleteMany({ where: { orgId: job.orgId, phone: "08019990001" } })
      .catch(() => undefined);
  }
});
