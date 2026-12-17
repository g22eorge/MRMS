import { describe, expect, test } from "bun:test";

import { signedBy } from "@/lib/notifications/client-words";
import { buildQuoteFollowUpMessages } from "@/lib/commercial/quote-followups";

describe("client messages end with the business's name (design review AH1a)", () => {
  test("the name goes on a line of its own at the end", () => {
    expect(signedBy("Hi Sam, your invoice is ready.", "Kato Repairs")).toBe("Hi Sam, your invoice is ready.\n\nKato Repairs");
  });

  test("a message already signed is not signed twice", () => {
    expect(signedBy("Hi Sam.\n\nKato Repairs\n", "Kato Repairs")).toBe("Hi Sam.\n\nKato Repairs");
  });

  test("no name, no line", () => {
    expect(signedBy("Hi Sam.", "  ")).toBe("Hi Sam.");
  });
});

describe("a quote with no number of its own (design review AH2e)", () => {
  test("is named by its job, not a made-up number", () => {
    const copy = buildQuoteFollowUpMessages({
      recipientName: "Sam",
      quoteNumber: "J-0042",
      quoteLabel: "the quote for job J-0042",
      currency: "UGX",
      daysPending: 3,
    });
    expect(copy.whatsappBody).toContain("following up on the quote for job J-0042");
    expect(copy.whatsappBody).not.toContain("Quote-");
    expect(copy.emailSubject).toBe("Following up on your quote");
  });
});
