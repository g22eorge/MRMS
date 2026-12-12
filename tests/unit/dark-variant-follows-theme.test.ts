import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const CSS = readFileSync("app/globals.css", "utf8");

test("dark: colours follow the theme chosen in the app, not only the computer", () => {
  // Without this, Light chosen on a dark-mode computer put dark-theme text
  // colours on white panels (contrast 1.2 on the billing page).
  const variant = CSS.slice(CSS.indexOf("@custom-variant dark"), CSS.indexOf(":root {"));
  expect(variant).toContain(".theme-blackgold");
  expect(variant).toContain(":root:not(.light)");
});
