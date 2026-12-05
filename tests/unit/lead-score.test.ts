import { describe, expect, test } from "bun:test";

import { followUpDigest, leadScore, leadTemperature } from "@/lib/leads/score";

const now = new Date("2026-12-06T09:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86400000);
const inDays = (n: number) => new Date(now.getTime() + n * 86400000);

describe("how likely a lead is to buy", () => {
  test("a proposal sent this week, with its next step planned, is hot", () => {
    const score = leadScore({ status: "PROPOSAL_SENT", estimatedValue: 500000, lastTouchAt: daysAgo(1), followUpAt: inDays(2) }, now);
    expect(score).toBe(100);
    expect(leadTemperature(score)).toBe("Hot");
  });

  test("a new lead taken today is warm", () => {
    const score = leadScore({ status: "NEW", estimatedValue: null, lastTouchAt: now, followUpAt: null }, now);
    expect(score).toBe(40);
    expect(leadTemperature(score)).toBe("Warm");
  });

  test("the same lead left alone for three weeks is cold", () => {
    const score = leadScore({ status: "NEW", estimatedValue: null, lastTouchAt: daysAgo(21), followUpAt: null }, now);
    expect(score).toBe(10);
    expect(leadTemperature(score)).toBe("Cold");
  });

  test("an overdue follow-up costs more than a planned one earns", () => {
    const base = { status: "QUALIFIED" as const, estimatedValue: null, lastTouchAt: daysAgo(10) };
    expect(leadScore({ ...base, followUpAt: inDays(1) }, now)).toBe(60);
    expect(leadScore({ ...base, followUpAt: daysAgo(1) }, now)).toBe(35);
  });

  test("a closed lead is all or nothing", () => {
    const closed = { estimatedValue: 900000, lastTouchAt: now, followUpAt: inDays(1) };
    expect(leadScore({ ...closed, status: "WON" }, now)).toBe(100);
    expect(leadScore({ ...closed, status: "LOST" }, now)).toBe(0);
    expect(leadScore({ ...closed, status: "STALE" }, now)).toBe(0);
  });

  test("the score never leaves 0 to 100", () => {
    expect(leadScore({ status: "NEW", estimatedValue: null, lastTouchAt: daysAgo(90), followUpAt: daysAgo(60) }, now)).toBe(0);
  });
});

describe("the follow-up reminder", () => {
  test("names one lead", () => {
    expect(followUpDigest(["Amina K"])).toBe("Amina K is due a follow-up today.");
  });

  test("counts many and names the first three", () => {
    expect(followUpDigest(["A", "B", "C", "D", "E"])).toBe("5 leads are due a follow-up today: A, B, C and 2 more.");
  });
});
