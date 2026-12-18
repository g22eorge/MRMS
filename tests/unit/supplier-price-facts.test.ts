import { describe, expect, test } from "bun:test";

import { daysPriceHolds, isPriceFresh, parseCondition, parseSource, priceAgeDays } from "@/lib/inventory/supplier-price-facts";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-19T09:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * DAY);

describe("supplier price freshness", () => {
  test("WhatsApp and phone prices hold for 7 days, everything else for 30", () => {
    expect(daysPriceHolds("WHATSAPP")).toBe(7);
    expect(daysPriceHolds("PHONE")).toBe(7);
    expect(daysPriceHolds("PRICE_LIST")).toBe(30);
    expect(daysPriceHolds(null)).toBe(30);
  });

  test("a price is fresh up to and including its last day", () => {
    expect(isPriceFresh({ validFrom: ago(7), source: "WHATSAPP" }, now)).toBe(true);
    expect(isPriceFresh({ validFrom: ago(8), source: "WHATSAPP" }, now)).toBe(false);
    expect(isPriceFresh({ validFrom: ago(20), source: "PRICE_LIST" }, now)).toBe(true);
    expect(isPriceFresh({ validFrom: ago(31), source: null }, now)).toBe(false);
  });

  test("age never goes below zero for a price dated ahead", () => {
    expect(priceAgeDays(new Date(now.getTime() + DAY), now)).toBe(0);
  });
});

describe("reading condition and source", () => {
  test("accepts the usual ways people write them", () => {
    expect(parseCondition("Refurbished")).toBe("REFURBISHED");
    expect(parseCondition("refurb")).toBe("REFURBISHED");
    expect(parseCondition("ex-UK")).toBe("UK_USED");
    expect(parseCondition("uk used")).toBe("UK_USED");
    expect(parseCondition("brand new")).toBe("NEW");
    expect(parseCondition("mint")).toBe(null);
    expect(parseSource("whatsapp")).toBe("WHATSAPP");
    expect(parseSource("price list")).toBe("PRICE_LIST");
    expect(parseSource("call")).toBe("PHONE");
    expect(parseSource("")).toBe(null);
  });
});
