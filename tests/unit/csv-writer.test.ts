import { describe, expect, test } from "bun:test";

import { csvCell, csvDate, csvDateTime, csvMoney, csvResponse, csvWords, toCsv } from "@/lib/csv";

describe("the spreadsheet-file writer", () => {
  test("a cell a spreadsheet would run as a formula is shown, not run", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+256700000000")).toBe("'+256700000000");
    expect(csvCell("@name")).toBe("'@name");
    expect(csvCell("-refund note")).toBe("'-refund note");
  });

  test("numbers, negative ones included, are left as numbers", () => {
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell("-5000.00")).toBe("-5000.00");
    expect(csvCell(12)).toBe("12");
  });

  test("commas, quotes and line breaks are quoted", () => {
    expect(csvCell("Kato, John")).toBe("\"Kato, John\"");
    expect(csvCell("5\" screen")).toBe("\"5\"\" screen\"");
    expect(csvCell("a\nb")).toBe("\"a\nb\"");
    expect(csvCell(null)).toBe("");
  });

  test("headings are the plain words, and an empty report still has them", () => {
    const csv = toCsv([] as Array<{ number: string }>, [{ key: "number", label: "Invoice number" }]);
    expect(csv).toBe("﻿Invoice number\r\n");
  });

  test("facts about the whole file go once at the top, and totals at the bottom", () => {
    const csv = toCsv(
      [{ name: "Screen", amount: "100.00" }, { name: "Battery", amount: "50.00" }],
      [{ key: "name", label: "Item" }, { key: "amount", label: "Amount" }],
      { about: [["Period", "2026-11"], ["Currency", "UGX"]], totals: { amount: "150.00" } },
    );
    expect(csv.split("\r\n")).toEqual([
      "﻿Period,2026-11", "Currency,UGX", "", "Item,Amount", "Screen,100.00", "Battery,50.00", "Total,150.00", "",
    ]);
  });

  test("dates are in the business's time zone, in one format", () => {
    const late = new Date("2026-12-06T22:30:00Z");
    expect(csvDate(late, "Africa/Kampala")).toBe("2026-12-07");
    expect(csvDateTime(late, "Africa/Kampala")).toBe("2026-12-07 01:30");
    expect(csvDate(null)).toBe("");
  });

  test("money and stored codes", () => {
    expect(csvMoney(12000)).toBe("12000.00");
    expect(csvMoney(null)).toBe("");
    expect(csvWords("PART_PAID")).toBe("Part paid");
    expect(csvWords("")).toBe("");
  });

  test("a file name loses slashes and spaces", () => {
    const res = csvResponse("x", "job list EIS/2026");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="job-list-EIS-2026.csv"');
  });
});
