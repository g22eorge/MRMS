import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";

import { installedAppIcons, tabIcons } from "@/lib/brand/site-icons";

// Care is Eagle Info's shop and Duukar is the product: neither may show the
// other's mark in a browser tab or on a phone's home screen.
const addresses = (care: boolean) => {
  const tab = tabIcons(care);
  return [...tab.icon, ...tab.apple].map((i) => i.url).concat(installedAppIcons(care).map((i) => i.src));
};

describe("each site shows its own small icons", () => {
  it("care shows Eagle's, from files that exist", () => {
    for (const url of addresses(true)) {
      expect(url).toContain("/brand/eagle-");
      expect(existsSync(`public${url.split("?")[0]}`)).toBe(true);
    }
    expect(existsSync("public/brand/eagle-favicon.ico")).toBe(true);
  });

  it("Duukar never shows Eagle's", () => {
    for (const url of addresses(false)) expect(url).not.toContain("eagle");
  });
});
