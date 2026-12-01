import { describe, expect, it } from "bun:test";

import {
  DEFAULT_COMMERCIAL_ORIGIN,
  commercialHost,
  commercialOrigin,
  commercialOrigins,
  isCommercialHost,
} from "../../lib/commercial-domain";
import { resolveDeploymentContext } from "../../lib/deployment-context";

describe("commercial domain", () => {
  it("defaults to app.eagleinfosolutions.com", () => {
    expect(commercialOrigin({})).toBe(DEFAULT_COMMERCIAL_ORIGIN);
    expect(commercialOrigins({})).toEqual([DEFAULT_COMMERCIAL_ORIGIN]);
    expect(commercialHost({})).toBe("app.eagleinfosolutions.com");
  });

  it("uses COMMERCIAL_APP_URL and keeps the old domain working", () => {
    const env = { COMMERCIAL_APP_URL: "https://duukapromax.com/" };
    expect(commercialOrigin(env)).toBe("https://duukapromax.com");
    expect(commercialHost(env)).toBe("duukapromax.com");
    expect(commercialOrigins(env)).toEqual(["https://duukapromax.com", DEFAULT_COMMERCIAL_ORIGIN]);
    expect(isCommercialHost("duukapromax.com", env)).toBe(true);
    expect(isCommercialHost("DuukaProMax.com:443", env)).toBe(true);
    expect(isCommercialHost("app.eagleinfosolutions.com", env)).toBe(true);
  });

  it("accepts aliases, with or without a scheme", () => {
    const env = { COMMERCIAL_APP_URL: "duukapromax.com", COMMERCIAL_APP_ALIASES: " www.duukapromax.com , ,https://old.example.com" };
    expect(commercialOrigins(env)).toEqual([
      "https://duukapromax.com",
      "https://www.duukapromax.com",
      "https://old.example.com",
      DEFAULT_COMMERCIAL_ORIGIN,
    ]);
  });

  it("never treats the shop or other hosts as commercial", () => {
    const env = { COMMERCIAL_APP_URL: "https://duukapromax.com" };
    expect(isCommercialHost("care.eagleinfosolutions.com", env)).toBe(false);
    expect(isCommercialHost("evil-duukapromax.com", env)).toBe(false);
    expect(isCommercialHost("localhost:3000", env)).toBe(false);
    expect(isCommercialHost(null, env)).toBe(false);
  });

  it("refuses a care. domain and falls back to the default", () => {
    const env = { COMMERCIAL_APP_URL: "https://care.example.com", COMMERCIAL_APP_ALIASES: "care.other.com,not a url" };
    expect(commercialOrigins(env)).toEqual([DEFAULT_COMMERCIAL_ORIGIN]);
  });

  it("a new commercial domain runs in multi-tenant mode", () => {
    expect(resolveDeploymentContext("duukapromax.com").mode).toBe("COMMERCIAL_MULTI_TENANT");
  });
});
