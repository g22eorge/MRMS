import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const PAGE = "/settings/notifications/whatsapp";
const shot = (page: import("@playwright/test").Page, name: string) => page.screenshot({ path: `look/${name}.png`, fullPage: true });

test("the WhatsApp screens", async ({ page }) => {
  await page.goto("/login");
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: "admin@eagle.local", password: "Admin123!" }, headers: { origin: "http://127.0.0.1:4173" } });
  expect(res.ok()).toBeTruthy();
  await page.goto(PAGE);
  await page.getByLabel("Business number").first().fill("+256700000000");
  await page.getByLabel("Phone number ID").first().fill("100000000000001");
  await page.getByLabel("Access token").first().fill("made-up-value-for-a-picture-0001");
  await page.getByRole("button", { name: /Connect WhatsApp|Save connection details/ }).click();
  await expect(page.getByRole("button", { name: "Save connection details" })).toBeVisible();
  await page.goto(PAGE);
  await expect(page.getByRole("button", { name: "Connect number" })).toBeVisible();
  await shot(page, "1-settings");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "2-settings-phone");
  await page.locator("#whatsapp-pin").fill("123456");
  await page.getByRole("button", { name: "Connect number" }).click();
  await expect(page.locator('p[role="alert"]').first()).toBeVisible({ timeout: 45000 });
  await shot(page, "3-connect-refused-phone");
  const org = await prisma.organization.findFirstOrThrow({ where: { id: "org_eis_01" } });
  await prisma.outboundMessage.create({ data: { orgId: org.id, channel: "WHATSAPP", type: "JOB_STATUS_UPDATE", status: "DEAD", to: "0", body: "x", attemptCount: 8, lastAttemptAt: new Date(), lastErrorCode: "API_ERROR_133010", lastError: "Account not registered" } });
  await page.goto("/dashboard");
  await expect(page.getByText("is not connected").first()).toBeVisible();
  await shot(page, "4-dashboard-phone");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/dashboard");
  await expect(page.getByText("is not connected").first()).toBeVisible();
  await page.screenshot({ path: "look/5-dashboard.png" });
  await page.goto("/ai-insights");
  await page.screenshot({ path: "look/6-insights.png" });
});
