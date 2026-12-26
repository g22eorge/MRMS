import { writeFileSync, mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

const SITES = { care: "http://care.localhost:4173", duukar: "http://app.localhost:4173" };
mkdirSync("look", { recursive: true });

for (const [name, origin] of Object.entries(SITES)) {
  test(`${name} shows its own logo`, async ({ page, request }) => {
    const shot = (n: string) => page.screenshot({ path: `look/${name}-${n}.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${origin}/`);
    await shot("home");
    const head = await page.evaluate(() => [...document.querySelectorAll('link[rel*="icon"], link[rel="manifest"]')].map((l) => l.outerHTML));
    writeFileSync(`look/${name}-head.txt`, head.join("\n"));
    const own = name === "care" ? "eagle" : "duukar";
    expect(head.join("\n")).toContain(own === "eagle" ? "/brand/eagle-icon-64.png" : "/brand/duukar-icon-64.png");
    if (own === "duukar") expect(head.join("\n")).not.toContain("eagle");
    writeFileSync(`look/${name}-manifest.json`, await (await request.get(`${origin}/manifest.webmanifest`)).text());
    writeFileSync(`look/${name}-favicon.ico`, await (await request.get(`${origin}/favicon.ico`)).body());
    for (const [file, url] of name === "care"
      ? [["app-icon", "/brand/eagle-app-icon-192.png"], ["iphone", "/brand/eagle-app-icon-180.png"]]
      : [["app-icon", "/pwa-icon/192"], ["iphone", "/apple-icon"]]) {
      const res = await request.get(`${origin}${url}`);
      expect(res.ok()).toBeTruthy();
      writeFileSync(`look/${name}-${file}.png`, await res.body());
    }
    await page.goto(`${origin}/status`);
    await shot("status");
    await page.goto(`${origin}/login`);
    await shot("login");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot("login-phone");
    await page.goto(`${origin}/`);
    await shot("home-phone");
    const res = await page.request.post(`${origin}/api/auth/sign-in/email`, { data: { email: "admin@eagle.test", password: "password123" }, headers: { origin } });
    expect(res.ok()).toBeTruthy();
    await page.goto(`${origin}/dashboard`);
    await shot("dashboard-phone");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${origin}/dashboard`);
    await shot("dashboard");
    if (name === "care") {
      for (const [kind, key] of [["INVOICE", "invoice_classic"], ["QUOTATION", "quote_classic"], ["RECEIPT", "receipt_classic"], ["JOB_CARD", "job_card_classic"]]) {
        const pdf = await page.request.get(`${origin}/api/templates/preview?kind=${kind}&key=${key}`);
        expect(pdf.headers()["content-type"]).toContain("pdf");
        writeFileSync(`look/${kind.toLowerCase()}.pdf`, await pdf.body());
      }
    }
  });
}
