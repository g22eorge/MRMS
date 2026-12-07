import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

/**
 * Behind Cloudflare every request reaches nginx from a Cloudflare address, so
 * the visitor's address (which the app's rate limits key on, via X-Real-IP)
 * must come from CF-Connecting-IP -- and only when the connection is from
 * Cloudflare, or anyone could set it. Ranges as published at
 * https://www.cloudflare.com/ips on 2026-12-07.
 */
const CLOUDFLARE_RANGES = [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
  "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
  "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
  "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32",
  "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
];

function httpsBlock(site: string): string {
  const conf = readFileSync(`deploy/edge/${site}.conf`, "utf8");
  const start = conf.indexOf("listen 443 ssl;");
  expect(start).toBeGreaterThan(-1);
  return conf.slice(start);
}

function trusted(block: string): string[] {
  return [...block.matchAll(/^\s*set_real_ip_from\s+([^;\s]+);/gm)].map((m) => m[1]);
}

describe("edge proxy behind Cloudflare", () => {
  for (const site of ["care", "app"]) {
    it(`${site}: takes the visitor address from CF-Connecting-IP, from Cloudflare only`, () => {
      const block = httpsBlock(site);
      expect(block).toMatch(/^\s*real_ip_header\s+CF-Connecting-IP;/m);
      expect(trusted(block).sort()).toEqual([...CLOUDFLARE_RANGES].sort());
    });

    it(`${site}: still answers certificate checks that Cloudflare sends over HTTPS`, () => {
      expect(httpsBlock(site)).toContain("location ^~ /.well-known/acme-challenge/ {");
    });
  }
});
