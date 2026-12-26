/**
 * The messages about money that Meta approves: each keeps Meta's rules, and
 * the code that sends it gives a value for every blank.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { MONEY_MESSAGES, moneyMessageBlanks, moneyMessageBody, moneyMessageForMeta } from "@/lib/notifications/money-messages";
import { heldByStop, stopMeansEverything } from "@/lib/notifications/whatsapp-opt-out-rules";

describe("the wording handed to Meta", () => {
  for (const message of MONEY_MESSAGES) {
    it(`${message.name} keeps Meta's rules`, () => {
      const text = moneyMessageForMeta(message, "Eagle Info Solutions");
      expect(text).not.toMatch(/^\s*\{\{|\}\}\s*$/);
      expect(text).not.toMatch(/\}\}\s*\{\{/);
      expect(text.length).toBeLessThanOrEqual(1024);
      expect(text).not.toMatch(/\{[a-zA-Z]/);
      expect(text.endsWith("Eagle Info Solutions")).toBe(true);
      // Numbered from 1, in order, with no gap, and an example for each.
      const blanks = moneyMessageBlanks(message);
      expect([...text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]))).toEqual(blanks.map((_, i) => i + 1));
      expect(Object.keys(message.samples).sort()).toEqual([...blanks].sort());
    });

    it(`${message.name} reads in the house style and is in the wording page`, () => {
      const words = moneyMessageBody(message, "Eagle Info Solutions").replace(/\{[a-zA-Z0-9]+\}/g, "");
      expect(words).not.toMatch(/['’\-–—]/);
      expect(readFileSync("docs/whatsapp-money-messages.md", "utf8")).toContain(moneyMessageForMeta(message, "Eagle Info Solutions"));
    });
  }

  it("every blank has a value where the message is sent", () => {
    const sources = [
      "lib/notifications/client-messages.ts", "lib/commercial/invoice-reminders.ts", "lib/commercial/quote-followups.ts",
      "lib/notifications/payment-reminders.ts", "lib/notifications/share-document.ts", "app/(app)/jobs/[id]/actions.ts",
    ].map((file) => readFileSync(file, "utf8"));
    for (const message of MONEY_MESSAGES) {
      const uses = sources.flatMap((source) => source.split(`"${message.key}"`).slice(1).map((after) => after.slice(0, 500)));
      expect(uses.length).toBeGreaterThan(0);
      for (const blank of moneyMessageBlanks(message)) {
        // The job page adds the client's name itself.
        if (blank === "customerName") continue;
        for (const use of uses) expect(`${message.key}: ${use}`).toMatch(new RegExp(`\\b${blank}\\b`));
      }
    }
  });
});

describe("what a STOP holds back", () => {
  it("is about the offers after an offer, and everything otherwise", () => {
    const stop = (lastMessageType: string | null, offersAlreadyOff = false, word: "STOP" | "STOP ALL" = "STOP") => stopMeansEverything({ word, lastMessageType, offersAlreadyOff });
    expect(stop("CAMPAIGN_MESSAGE")).toBe(false);
    expect(stop("CLIENT_FOLLOW_UP")).toBe(false);
    expect(stop("CAMPAIGN_MESSAGE", true)).toBe(true);
    expect(stop("CAMPAIGN_MESSAGE", false, "STOP ALL")).toBe(true);
    expect(stop("JOB_STATUS_UPDATE")).toBe(true);
    expect(stop(null)).toBe(true);
  });

  it("is what the system sends by itself, not a person's reply, a document or the answer to the STOP", () => {
    const held = (type: string, templateKey: string | null = null) => heldByStop({ type, templateKey }, "PDF");
    expect(held("JOB_CREATED", "JOB_CREATED")).toBe(true);
    expect(held("INVOICE_REMINDER")).toBe(true);
    expect(held("STAFF_REPLY")).toBe(false);
    expect(held("JOB_STATUS_UPDATE", "PDF")).toBe(false);
    expect(held("CAMPAIGN_MESSAGE", "STOP_ANSWER")).toBe(false);
  });
});
