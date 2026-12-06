import { currencyDecimals } from "@/lib/currency";

/**
 * Product prices on an invoice in another currency.
 *
 * A product's price is kept in the home currency. On an invoice in another
 * currency it is converted at the invoice's rate, rounded up so the line never
 * falls below the product's minimum. The conversion must not depend on the
 * order the form was filled in: when the rate or the currency changes, every
 * line whose price came from a product is converted again, and a price typed
 * by hand is left as typed.
 */
export type DocMoney = {
  homeCurrency: string;
  currency: string;
  /** Home currency units for 1 of the invoice's currency. */
  rate: number | null | undefined;
};

/** A home-currency price shown in the invoice's currency. */
export function priceInDocCurrency(homePrice: number, money: DocMoney): number {
  const rate = Number(money.rate);
  if (money.currency === money.homeCurrency || !(rate > 0)) return homePrice;
  const factor = 10 ** currencyDecimals(money.currency);
  return Math.ceil((homePrice / rate) * factor - 1e-9) / factor;
}

/**
 * What the form remembers about a line whose price it filled in from a
 * product: which product, its home price, and the price it put in the box.
 */
export type ProductPriceMark = { partId: string; homePrice: number; price: number };
export type ProductPriceMarks = Record<number, ProductPriceMark>;

type PricedLine = { key: number; partId: string; unitPrice: number };

/** A line still shows the price the form filled in from its product. */
export function priceCameFromProduct(line: PricedLine, mark: ProductPriceMark | undefined): mark is ProductPriceMark {
  return Boolean(mark) && Boolean(line.partId) && mark!.partId === line.partId && line.unitPrice === mark!.price;
}

/**
 * Convert again every line whose price came from a product. A line with a
 * hand-typed price, or with no product, comes back untouched. `changed` is
 * false when nothing moved, so the caller can skip a state update.
 */
export function reconvertProductLines<T extends PricedLine>(
  lines: T[],
  marks: ProductPriceMarks,
  money: DocMoney,
): { lines: T[]; marks: ProductPriceMarks; changed: boolean } {
  let changed = false;
  const nextMarks: ProductPriceMarks = { ...marks };
  const nextLines = lines.map((line) => {
    const mark = marks[line.key];
    if (!priceCameFromProduct(line, mark)) return line;
    const price = priceInDocCurrency(mark.homePrice, money);
    if (price === line.unitPrice) return line;
    changed = true;
    nextMarks[line.key] = { ...mark, price };
    return { ...line, unitPrice: price };
  });
  return changed ? { lines: nextLines, marks: nextMarks, changed } : { lines, marks, changed };
}
