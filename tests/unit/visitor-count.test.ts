import { describe, expect, it } from "bun:test";

import {
  COUNTED_HOST, COUNTING_HOSTS, COUNT_ORIGIN, DUUKAR_HOST, campaignTags, countBody, countedPage, duukarPage, referringSite,
} from "../../lib/visitor-count";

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

  it("counts on the repair shop's address and duukar.com only", () => {
    for (const hostname of ["app.eagleinfosolutions.com", "shop.example.com", "localhost", "care.example.com", "duukar.com.evil.example"]) {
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

describe("Duukar's own pages", () => {
  const duukar = { ...visit, hostname: DUUKAR_HOST };

  it("counts the public Duukar pages, under duukar.com", () => {
    for (const path of ["/", "/for/repair-shops", "/for/wholesalers/", "/privacy", "/terms"]) expect(duukarPage(path)).not.toBeNull();
    for (const hostname of [DUUKAR_HOST, `www.${DUUKAR_HOST}`]) {
      expect(countBody({ ...duukar, hostname })!.payload.hostname).toBe(DUUKAR_HOST);
    }
  });

  it("never counts Duukar's sign-in, sign-up or business pages", () => {
    for (const path of ["/login", "/register", "/dashboard", "/jobs/abc", "/invite/secret-token", "/for/a/b", "/status/EIS-0005"]) {
      expect(duukarPage(path)).toBeNull();
      expect(countBody({ ...duukar, pathname: path })).toBeNull();
    }
  });

  it("keeps the campaign tags and nothing else from the address", () => {
    const search = "?utm_source=partner&utm_medium=banner&utm_campaign=linkback&email=jane%40example.com&token=abc";
    expect(campaignTags(search)).toBe("?utm_source=partner&utm_medium=banner&utm_campaign=linkback");
    const body = countBody({ ...duukar, search });
    expect(body!.payload.url).toBe("/?utm_source=partner&utm_medium=banner&utm_campaign=linkback");
    expect(JSON.stringify(body)).not.toContain("jane");
    expect(JSON.stringify(body)).not.toContain("token");
    expect(campaignTags("?q=jane")).toBe("");
    expect(countBody({ ...duukar, pathname: "/for/retail-shops", search: "" })!.payload.url).toBe("/for/retail-shops");
  });

  it("sends no campaign tags from the repair shop's address", () => {
    expect(countBody({ ...visit, search: "?utm_source=partner" })!.payload.url).toBe("/");
  });

  it("sends no events from duukar.com", () => {
    expect(countBody(duukar, "Repair request sent")).toBeNull();
  });

  it("does not name its own sites as the one that sent the visitor", () => {
    expect(referringSite("https://duukar.com/for/retail-shops")).toBe("");
    expect(referringSite("https://partner.example.com/tools?id=4")).toBe("https://partner.example.com/");
  });
});

describe("the security policy", () => {
  it("lets only the counting addresses reach the counter, and runs no outside script", async () => {
    // The policy is sent only in production, which the config reads as it loads.
    Object.assign(process.env, { NODE_ENV: "production" });
    const { default: nextConfig } = await import("../../next.config");
    const policies = (await nextConfig.headers!()).flatMap((rule) =>
      rule.headers
        .filter((h) => h.key === "Content-Security-Policy")
        .map((h) => ({ source: rule.source, has: rule.has, directives: h.value.split("; ") })),
    );
    // The sign-up page and the businesses' request forms have their own
    // policy for the robot check (test below).
    const robotPages = policies.filter((p) => p.source === "/register" || p.source === "/repair/:slug" || (p.source === "/" && p.has));
    expect(robotPages).toHaveLength(3);
    for (const page of robotPages) {
      expect(page.directives).toContain(`connect-src 'self' https://challenges.cloudflare.com ${COUNT_ORIGIN}`);
      policies.splice(policies.indexOf(page), 1);
    }
    expect(policies).toHaveLength(1 + COUNTING_HOSTS.length);
    const [shared, ...counting] = policies;
    expect(shared.has).toBeUndefined();
    expect(shared.directives).toContain("connect-src 'self'");
    // Later rules win, so the counting addresses must come after the shared policy.
    expect(counting.map((p) => p.has)).toEqual(COUNTING_HOSTS.map((value) => [{ type: "host", value }]));
    expect(COUNTING_HOSTS).toEqual([COUNTED_HOST, "duukar.com", "www.duukar.com"]);
    for (const p of counting) expect(p.directives).toContain(`connect-src 'self' ${COUNT_ORIGIN}`);
    for (const policy of policies) expect(policy.directives).toContain("script-src 'self' 'unsafe-inline'");
  });

  it("lets only the sign-up page and the request forms load Cloudflare's robot check (owner, 2026-12-21 to 2026-12-23)", async () => {
    Object.assign(process.env, { NODE_ENV: "production" });
    const { default: nextConfig } = await import("../../next.config");
    const rules = await nextConfig.headers!();
    const withCloudflare = rules.filter((rule) =>
      rule.headers.some((h) => h.key === "Content-Security-Policy" && h.value.includes("challenges.cloudflare.com")),
    );
    expect(withCloudflare.map((rule) => rule.source)).toEqual(["/register", "/repair/:slug", "/"]);
    // Care's home page only: duukar.com's home page has no form.
    expect(withCloudflare[2].has).toEqual([{ type: "host", value: COUNTED_HOST }]);
    const policy = withCloudflare[0].headers.find((h) => h.key === "Content-Security-Policy")!.value.split("; ");
    expect(policy).toContain("script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com");
    expect(policy).toContain("frame-src 'self' https://challenges.cloudflare.com");
  });
});
