import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { flashError } from "@/lib/flash";

/**
 * A refused POS action (short stock, over-refund, closed sale) used to redirect
 * to /pos/<id>?error=..., and the page drew a banner from that parameter. The
 * parameter stayed in the address, so the banner was still on screen after the
 * cashier's next action succeeded: a paid sale showing "Not enough stock".
 *
 * Refusals now travel as a flash message, which <FlashToast> shows once and
 * strips from the address.
 */
describe("a refused POS action", () => {
  const src = readFileSync("app/(app)/pos/[id]/page.tsx", "utf8");

  it("is reported as a one-time flash message", () => {
    expect(src).toContain("redirect(flashError(`/pos/${saleId}`, message))");
  });

  it("leaves nothing in the address for the sale page to keep drawing", () => {
    expect(src).not.toContain("?error=");
    expect(src).not.toContain("errorMessage");
  });

  it("carries the reason in the parameter the toast reads", () => {
    const url = flashError("/pos/sale_1", "Not enough stock — only 3 of Cable on hand.");
    expect(new URL(url, "http://x").searchParams.get("failed")).toBe("Not enough stock — only 3 of Cable on hand.");
  });
});
