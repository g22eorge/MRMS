import { afterAll, describe, expect, it, mock } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

let sent: Record<string, string> = {};
mock.module("next/headers", () => ({ headers: async () => new Headers(sent) }));
let liveTrades: string[] = [];
mock.module("@/lib/trades/release", () => ({ tradesOfferedAtSignUp: async () => liveTrades.map((key) => ({ key })) }));
const { default: sitemap } = await import("../../app/sitemap");
const { withoutWww } = await import("../../lib/commercial-domain");
const { TRADE_TEMPLATES } = await import("../../lib/trades/templates");
const { AUDIENCES, audienceBySlug } = await import("../../lib/duukar-audiences");
const AUDIENCE_PAGE = "app/(public)/for/[slug]/page.tsx";

const before = process.env.COMMERCIAL_APP_URL;
process.env.COMMERCIAL_APP_URL = "https://duukar.com";
afterAll(() => {
  if (before === undefined) delete process.env.COMMERCIAL_APP_URL;
  else process.env.COMMERCIAL_APP_URL = before;
});

const urls = async (host: string) => {
  sent = { host, "x-forwarded-proto": "https" };
  return (await sitemap()).map((page) => page.url);
};

/** The page file behind a listed address, so a listed page is a real one. */
const FILES: Record<string, string> = {
  "/": "app/page.tsx",
  "/help/install": "app/(public)/help/install/page.tsx",
  "/terms": "app/(legal)/terms/page.tsx",
  "/privacy": "app/(legal)/privacy/page.tsx",
  "/status": "app/status/page.tsx",
};

describe("what Google is told about", () => {
  it("Duukar's own pages, at the address in use, from any of its addresses", async () => {
    liveTrades = TRADE_TEMPLATES.map((t) => t.key);
    const expected = ["/", ...AUDIENCES.map((a) => `/for/${a.slug}`), "/help/install", "/terms", "/privacy"].map(
      (path) => `https://duukar.com${path}`,
    );
    expect(await urls("duukar.com")).toEqual(expected);
    expect(await urls("app.eagleinfosolutions.com")).toEqual(expected);
  });

  it("care's pages at care's address", async () => {
    expect(await urls("care.eagleinfosolutions.com")).toEqual([
      "https://care.eagleinfosolutions.com/",
      "https://care.eagleinfosolutions.com/status",
    ]);
  });

  it("every listed page exists, does not only redirect, and names itself as the original", async () => {
    for (const url of [...(await urls("duukar.com")), ...(await urls("care.eagleinfosolutions.com"))]) {
      const path = new URL(url).pathname;
      if (path.startsWith("/for/")) {
        // One page file serves every kind of business; each slug must be one it knows.
        expect(audienceBySlug(path.slice("/for/".length))).toBeDefined();
        expect(readFileSync(AUDIENCE_PAGE, "utf8")).toContain("canonical: `/for/${audience.slug}`");
        continue;
      }
      expect(existsSync(FILES[path])).toBe(true);
      expect(readFileSync(FILES[path], "utf8")).toContain(`canonical: "${path}"`);
    }
  });

  it("no page inherits the homepage as its original, and one client's repair stays out", () => {
    expect(readFileSync("app/layout.tsx", "utf8")).not.toContain("canonical:");
    expect(readFileSync("app/status/[...jobNumber]/page.tsx", "utf8")).toContain("index: false");
  });

  it("invitations, password resets, the client portal and the feedback form stay out of search", () => {
    for (const file of ["app/(auth)/layout.tsx", "app/(portal)/layout.tsx", "app/(public)/feedback/page.tsx"]) {
      expect(readFileSync(file, "utf8")).toContain("index: false");
    }
    const register = readFileSync("app/(auth)/register/page.tsx", "utf8");
    expect(register).toContain("index: true");
    expect(register).toContain('canonical: "/register"');
    // Sign in stays out of search, so searches land on the home page or /register.
    const login = readFileSync("app/(auth)/login/page.tsx", "utf8");
    expect(login).toContain("index: false");
    expect(login).toContain('canonical: "/login"');
  });
});

describe("the pages for each kind of business", () => {
  it("a trade nobody can pick yet has no page listed", async () => {
    liveTrades = ["garage"];
    const listed = (await urls("duukar.com")).filter((url) => url.includes("/for/"));
    expect(listed).toContain("https://duukar.com/for/garages");
    expect(listed).toContain("https://duukar.com/for/repair-shops");
    expect(listed).toContain("https://duukar.com/for/retail-shops");
    expect(listed).not.toContain("https://duukar.com/for/tailors");
  });

  it("each names a real trade, and says something of its own at a length Google shows", () => {
    const keys = new Set(TRADE_TEMPLATES.map((t) => t.key));
    for (const a of AUDIENCES) {
      if (a.trade) expect(keys.has(a.trade)).toBe(true);
      expect(`${a.title} | Duukar`.length).toBeLessThanOrEqual(68);
      expect(a.description.length).toBeGreaterThanOrEqual(110);
      expect(a.description.length).toBeLessThanOrEqual(160);
      expect(JSON.stringify(a)).not.toMatch(/[\u2013\u2014]/);
    }
    for (const field of ["slug", "title", "description", "h1", "lead"] as const) {
      expect(new Set(AUDIENCES.map((a) => a[field])).size).toBe(AUDIENCES.length);
    }
  });

  it("the home page links to them, so they can be found", () => {
    const home = readFileSync("app/page.tsx", "utf8");
    expect(home).toContain("audiences.map");
    expect(home).toContain("href={`/for/${a.slug}`}");
  });
});

describe("www.duukar.com", () => {
  const env = { COMMERCIAL_APP_URL: "https://duukar.com", COMMERCIAL_APP_ALIASES: "https://www.duukar.com" };
  const go = (host: string, path = "/", method = "GET") => withoutWww({ host, path, method }, env);

  it("goes to duukar.com", () => {
    expect(go("www.duukar.com")).toBe("https://duukar.com");
    expect(go("WWW.duukar.com:443", "/for/garages")).toBe("https://duukar.com");
  });

  it("leaves every other address, the API and Android's link check alone", () => {
    for (const host of ["duukar.com", "care.eagleinfosolutions.com", "app.eagleinfosolutions.com", "www.example.com", "localhost:3000"]) {
      expect(go(host)).toBeNull();
    }
    expect(go("www.duukar.com", "/api/health")).toBeNull();
    expect(go("www.duukar.com", "/.well-known/assetlinks.json")).toBeNull();
    expect(go("www.duukar.com", "/login", "POST")).toBeNull();
  });
});
