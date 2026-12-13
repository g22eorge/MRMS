import { describe, expect, it } from "bun:test";

import { COUNTED_HOST, COUNT_ORIGIN, countBody, countedPage, referringSite } from "../../lib/visitor-count";

const visit = {
  hostname: COUNTED_HOST,
  pathname: "/",
  referrer: "",
  language: "en-GB",
  screen: "390x844",
};

describe("which pages are counted", () => {
  it("counts the public pages", () => {
    for (const path of ["/", "/status", "/feedback", "/privacy", "/terms"]) expect(countedPage(path)).toBe(path);
  });

  it("never counts staff, sign-in, client-portal or link-with-a-token pages", () => {
    for (const path of [
      "/dashboard", "/jobs/abc", "/clients", "/login", "/login/verify", "/register", "/reset-password",
      "/invite/secret-token", "/portal", "/portal/repairs/1", "/platform", "/feedback/rate", "/feedback/outcome",
      "/statusboard",
    ]) expect(countedPage(path)).toBeNull();
  });

  it("counts on the repair shop's address only", () => {
    for (const hostname of ["app.eagleinfosolutions.com", "duukar.com", "www.duukar.com", "localhost", "care.example.com"]) {
      expect(countBody({ ...visit, hostname })).toBeNull();
    }
    expect(countBody(visit)).not.toBeNull();
  });
});

describe("what is sent", () => {
  it("never carries a job number", () => {
    for (const pathname of ["/status/EIS/JOB/2026/11/0005", "/status/EIS-0005/"]) {
      const body = countBody({ ...visit, pathname }, "Repair status seen");
      expect(body?.payload.url).toBe("/status/job");
      expect(JSON.stringify(body)).not.toContain("0005");
    }
  });

  it("names the site a visitor came from, not the page or search on it", () => {
    expect(referringSite("https://www.google.com/search?q=jane+doe")).toBe("https://www.google.com/");
    expect(referringSite(`https://${COUNTED_HOST}/status/EIS/2026/0005`)).toBe("");
    expect(referringSite("")).toBe("");
    expect(referringSite("android-app://com.whatsapp/")).toBe("");
  });

  it("sends exactly these fields and no others", () => {
    expect(Object.keys(countBody(visit)!.payload).sort()).toEqual(
      ["hostname", "language", "referrer", "screen", "url", "website"],
    );
    expect(countBody(visit, "Repair request sent")!.payload.name).toBe("Repair request sent");
  });
});

describe("the security policy", () => {
  it("lets only the repair shop's address reach the counter, and runs no outside script", async () => {
    // The policy is sent only in production, which the config reads as it loads.
    Object.assign(process.env, { NODE_ENV: "production" });
    const { default: nextConfig } = await import("../../next.config");
    const policies = (await nextConfig.headers!()).flatMap((rule) =>
      rule.headers
        .filter((h) => h.key === "Content-Security-Policy")
        .map((h) => ({ has: rule.has, directives: h.value.split("; ") })),
    );
    expect(policies).toHaveLength(2);
    const [shared, care] = policies;
    expect(shared.has).toBeUndefined();
    expect(shared.directives).toContain("connect-src 'self'");
    // Later rules win, so the shop's address must come second.
    expect(care.has).toEqual([{ type: "host", value: COUNTED_HOST }]);
    expect(care.directives).toContain(`connect-src 'self' ${COUNT_ORIGIN}`);
    for (const policy of policies) expect(policy.directives).toContain("script-src 'self' 'unsafe-inline'");
  });
});
