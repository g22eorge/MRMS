import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { Glob } from "bun";

import { printedDeviceName, shownDeviceName } from "@/lib/jobs/device-name";

describe("the device name on a customer's documents", () => {
  test("says the brand once when the model already starts with it", () => {
    expect(printedDeviceName("HP", "HP ENVY X360 2in 1")).toBe("HP ENVY X360 2in 1");
    expect(printedDeviceName("MacBook pro", "MacBook pro 14 inch")).toBe("MacBook pro 14 inch");
    expect(printedDeviceName("Hp", "HP")).toBe("HP");
    expect(printedDeviceName(" Lenovo  thinkbook ", "Lenovo Thinkbook 14")).toBe("Lenovo Thinkbook 14");
    expect(printedDeviceName("hp", "hp15-bs1np")).toBe("hp15-bs1np");
  });

  test("says shared words once when the brand ends with them", () => {
    expect(printedDeviceName("Lenovo ThinkPad", "ThinkPad")).toBe("Lenovo ThinkPad");
    expect(printedDeviceName("LENOVO THINKPAD", "ThinkPad T480")).toBe("LENOVO THINKPAD T480");
    expect(printedDeviceName("Galaxy 10", "10 Plus")).toBe("Galaxy 10 10 Plus");
  });

  test("keeps both when the model does not repeat the brand", () => {
    expect(printedDeviceName("Apple", "MacBook Pro 13")).toBe("Apple MacBook Pro 13");
    expect(printedDeviceName("Go", "Google Pixel")).toBe("Go Google Pixel");
    expect(printedDeviceName("Dell", "Inspiron by Dell")).toBe("Dell Inspiron by Dell");
  });

  test("copes with either being missing", () => {
    expect(printedDeviceName("Dell", null)).toBe("Dell");
    expect(printedDeviceName("", "XPS 13")).toBe("XPS 13");
    expect(printedDeviceName(undefined, " ")).toBe("");
  });

  test("no printed document joins brand and model by hand", () => {
    for (const file of [
      "lib/pdf/generate-assessment.ts", "lib/pdf/generate-invoice.ts", "lib/pdf/generate-job-card.ts",
      "lib/pdf/generate-quotation.ts", "lib/pdf/document-renderers.ts",
      "lib/commercial/job-invoice-lines.ts", "lib/commercial/delivery-note-from-invoice.ts",
    ]) {
      const source = readFileSync(file, "utf8");
      expect(source).toContain("printedDeviceName(");
      expect(source).not.toMatch(/brand\} \$\{|\.brand, \w+\.model\]/);
    }
  });
});

describe("the device name on a screen or in a message", () => {
  test("says the brand once and leaves out Unknown", () => {
    expect(shownDeviceName("HP", "HP ENVY X360")).toBe("HP ENVY X360");
    expect(shownDeviceName("Unknown", "XPS 13")).toBe("XPS 13");
    expect(shownDeviceName("Dell", "Unknown")).toBe("Dell");
    expect(shownDeviceName("Unknown", "Unknown")).toBe("");
    expect(shownDeviceName(null, undefined)).toBe("");
  });

  test("nothing joins brand and model by hand", async () => {
    const byHand = [
      /brand\)?(?: \?\? "")?\}\s+\$?\{[^{}]*\bmodel\b/i,
      /\[[^[\]]*\bbrand,\s[^[\]]*\bmodel\]\s*\.filter\([^\n]*\)\s*\.join\(/i,
    ];
    const found: string[] = [];
    for (const root of ["app", "components", "emails", "lib"]) {
      for await (const file of new Glob("**/*.{ts,tsx}").scan(root)) {
        const source = readFileSync(`${root}/${file}`, "utf8");
        if (byHand.some((pattern) => pattern.test(source))) found.push(`${root}/${file}`);
      }
    }
    expect(found).toEqual([]);
  });
});
