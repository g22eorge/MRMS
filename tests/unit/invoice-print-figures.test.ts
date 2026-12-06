import { describe, expect, test } from "bun:test";

import { invoicePrintFigures } from "@/lib/pdf/document-renderers";

const line = (lineTotal: number, taxAmount = 0) => ({ description: "Screen", quantity: 1, unitPrice: lineTotal, discountAmount: 0, lineTotal, taxAmount });

describe("what an invoice prints", () => {
  test("its own lines, with their tax, when it has them", () => {
    const figures = invoicePrintFigures({ totalAmount: 118000, lines: [line(100000, 18000)] });
    expect(figures).toMatchObject({ subtotal: 100000, taxAmount: 18000 });
    expect(figures.lines).toHaveLength(1);
    expect(figures.lines[0].description).toBe("Screen");
  });

  test("its total as one line when it has no lines", () => {
    const figures = invoicePrintFigures({ totalAmount: 290000, subject: "Laptop repair", lines: [] });
    expect(figures.subtotal + figures.taxAmount).toBe(290000);
    expect(figures.lines).toEqual([
      { description: "Laptop repair", quantity: 1, unitPrice: 290000, discountAmount: 0, lineTotal: 290000, taxAmount: 0 },
    ]);
  });

  test("its total as one line when its lines add up to nothing", () => {
    const figures = invoicePrintFigures({ totalAmount: 290000, lines: [line(0)] });
    expect(figures.subtotal).toBe(290000);
    expect(figures.lines[0]).toMatchObject({ description: "Screen", lineTotal: 290000 });
  });

  test("nothing invented for an invoice that really is zero", () => {
    expect(invoicePrintFigures({ totalAmount: 0, lines: [] })).toEqual({ subtotal: 0, taxAmount: 0, lines: [] });
  });
});
