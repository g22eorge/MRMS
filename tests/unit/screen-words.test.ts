import { describe, expect, test } from "bun:test";

import { screenWordsFor } from "@/lib/trades/screen-words";
import { TRADE_TEMPLATES, tradeTemplate } from "@/lib/trades/templates";

describe("screen words", () => {
  test("repair keeps its own words", () => {
    const sw = screenWordsFor(tradeTemplate("repair"));
    expect(sw.staged).toBe(false);
    expect(sw.work).toBe("repair");
    expect(sw.Works).toBe("Repairs");
    expect(sw.worker).toBe("technician");
    expect(sw.item).toBe("device");
  });

  test("a garage speaks of jobs, vehicles and its own workers", () => {
    const sw = screenWordsFor(tradeTemplate("garage"));
    expect(sw.staged).toBe(true);
    expect(sw.work).toBe("job");
    expect(sw.Works).toBe("Jobs");
    expect(sw.Item).toBe(sw.item.charAt(0).toUpperCase() + sw.item.slice(1));
    expect(sw.item).not.toBe("device");
  });

  test("no trade other than repair says repair, device or technician", () => {
    for (const t of TRADE_TEMPLATES.filter((x) => x.key !== "repair")) {
      const sw = screenWordsFor(t);
      const said = [sw.work, sw.works, sw.item, sw.items].join(" ").toLowerCase();
      expect(said).not.toContain("repair");
      expect(said).not.toContain("device");
    }
  });

  test("words a business set for its own trade come through", () => {
    const base = tradeTemplate("custom");
    const sw = screenWordsFor({ ...base, words: { ...base.words, item: "hive", items: "hives", worker: "beekeeper", workers: "beekeepers" } });
    expect(sw.Item).toBe("Hive");
    expect(sw.Workers).toBe("Beekeepers");
    expect(sw.work).toBe("job");
  });
});

import { readableDateAnswer } from "@/lib/trades/intake";
import { clientCollects } from "@/lib/trades/org-trade";
import { invoiceTerms } from "@/lib/quote-terms";

describe("what a trade's documents and pages print", () => {
  test("a date answer reads as a date", () => {
    expect(readableDateAnswer("2027-01-09")).toBe("9 Jan 2027");
    expect(readableDateAnswer("next week")).toBe("next week");
  });

  test("only a business whose clients collect prints collection terms", () => {
    expect(clientCollects(tradeTemplate("repair"))).toBe(true);
    expect(clientCollects(tradeTemplate("tailoring"))).toBe(true);
    expect(clientCollects(tradeTemplate("furniture"))).toBe(false);
    expect(clientCollects(tradeTemplate("clearing"))).toBe(false);
    const delivered = invoiceTerms(null, "REPAIR", { trade: { warranty: false, collects: false } });
    expect(delivered).not.toContain("not collected");
    const collected = invoiceTerms(null, "REPAIR", { trade: { warranty: false, collects: true } });
    expect(collected).toContain("not collected");
  });
});

import { inTradeWords } from "@/lib/help/trade-guides";

describe("help in a trade's words", () => {
  test("repair is untouched and a trade reads its own nouns", () => {
    expect(inTradeWords("Book in a repair for a device.", screenWordsFor(tradeTemplate("repair")))).toBe("Book in a repair for a device.");
    const garage = screenWordsFor(tradeTemplate("garage"));
    const out = inTradeWords("Book in a repair for a device, then give it to a technician.", garage);
    expect(out).not.toMatch(/repair|device|technician/i);
    expect(out).toContain(`${garage.item}`);
  });
});
