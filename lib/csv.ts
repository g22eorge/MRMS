/**
 * The one spreadsheet-file writer. Every CSV download goes through it.
 *
 * There were four copies, each a little different: developer names as
 * headings, two date formats, two money formats, no protection against a
 * cell that a spreadsheet would run as a formula, and no byte-order mark, so
 * Excel garbled anything outside plain ASCII. One writer, one set of rules:
 *
 * - headings are plain words, given by the caller as `{ key, label }`;
 * - the file starts with a byte-order mark and uses CRLF line ends;
 * - a text cell that starts with = + - @ (or a tab or return) is prefixed with
 *   an apostrophe, so it is shown, not run. A plain number is left alone;
 * - facts true of the whole file (business, period, currency, when it was
 *   made) go once in `about` lines at the top, not on every row;
 * - with no rows the headings are still written, so an empty report is a
 *   file that says "nothing", not a zero-byte download.
 */
import { calendarDateIn } from "@/lib/date-ranges";

export type CsvColumn<Row> = { key: keyof Row & string; label: string };
export type CsvCell = string | number | boolean | Date | null | undefined;

const BOM = "﻿";
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/** One cell, made safe to open in a spreadsheet. */
export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text) && !PLAIN_NUMBER.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv<Row extends Record<string, CsvCell>>(
  rows: Row[],
  columns: CsvColumn<Row>[],
  options: { about?: Array<[label: string, value: CsvCell]>; totals?: Partial<Record<keyof Row & string, CsvCell>> } = {},
): string {
  const lines: string[] = [];
  for (const [label, value] of options.about ?? []) lines.push(`${csvCell(label)},${csvCell(value)}`);
  if (options.about?.length) lines.push("");
  lines.push(columns.map((c) => csvCell(c.label)).join(","));
  for (const row of rows) lines.push(columns.map((c) => csvCell(row[c.key])).join(","));
  if (options.totals && rows.length > 0) {
    lines.push(columns.map((c, i) => csvCell(options.totals![c.key] ?? (i === 0 ? "Total" : ""))).join(","));
  }
  return BOM + lines.join("\r\n") + "\r\n";
}

/** A download response. The file name loses anything a file system refuses. */
export function csvResponse(csv: string, filename: string): Response {
  const safe = filename.replace(/[\\/:*?"<>|\s]+/g, "-").replace(/-+/g, "-");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${safe.endsWith(".csv") ? safe : `${safe}.csv`}"`,
      "cache-control": "no-store",
    },
  });
}

const two = (n: number) => String(n).padStart(2, "0");

/** A day as 2026-12-06, in the business's time zone. Empty for no date. */
export function csvDate(value: Date | null | undefined, zone?: string): string {
  if (!value) return "";
  const { year, month, day } = calendarDateIn(value, zone);
  return `${year}-${two(month)}-${two(day)}`;
}

/** A moment as 2026-12-06 14:05, in the business's time zone. */
export function csvDateTime(value: Date | null | undefined, zone?: string): string {
  if (!value) return "";
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(value);
  return `${csvDate(value, zone)} ${time}`;
}

/** Money as 12000.00: a number a spreadsheet can add up. Empty for none. */
export function csvMoney(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? "" : value.toFixed(2);
}

/** A stored code as words: PART_PAID becomes "Part paid". */
export function csvWords(value: string | null | undefined): string {
  if (!value) return "";
  const words = value.replaceAll("_", " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
