import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { makePracticeData, parseDump } from "../../scripts/pg/practice-data.mjs";

/**
 * db/init/01-data.sql is in git, so nothing a person typed may be in it. These
 * check the committed file, and the script that makes it.
 */

type Block = { table: string; columns: string[]; rows: string[][] };
const blocksOf = (sql: string) => (parseDump(sql) as Array<string | Block>).filter((p): p is Block => typeof p !== "string");
const column = (blocks: Block[], table: string, name: string) => {
  const b = blocks.find((x) => x.table === table)!;
  return b.rows.map((r) => r[b.columns.indexOf(name)]);
};
const num = (v: string) => (v === "\\N" ? 0 : Number(v));
const copy = (table: string, columns: string[], rows: string[][]) =>
  `COPY public."${table}" (${columns.map((c) => `"${c}"`).join(", ")}) FROM stdin;\n${rows.map((r) => r.join("\t")).join("\n")}\n\\.\n`;

const committed = readFileSync(join(import.meta.dir, "..", "..", "db", "init", "01-data.sql"), "utf8");

describe("the committed practice database", () => {
  const blocks = blocksOf(committed);
  const text = blocks.flatMap((b) => b.rows.flat()).join("\n");

  test("has only phone numbers, mailboxes, links and addresses set aside for examples", () => {
    expect((text.match(/\+?256\d{9}/g) ?? []).filter((p) => !/^\+25670000\d{4}$/.test(p))).toEqual([]);
    expect((text.match(/\b0[37]\d{8}\b/g) ?? [])).toEqual([]);
    expect([...new Set((text.match(/@[a-z0-9.-]+/gi) ?? []))].sort()).toEqual(["@eagle.test", "@example.test"]);
    expect((text.match(/https?:\/\/[^/\s]+/g) ?? []).filter((u) => u !== "https://files.example.test")).toEqual([]);
    expect((text.match(/\b\d{1,3}(\.\d{1,3}){3}\b/g) ?? []).filter((ip) => !ip.startsWith("192.0.2."))).toEqual([]);
  });

  test("names nobody", () => {
    const only = (table: string, name: string, shape: RegExp) =>
      expect(column(blocks, table, name).filter((v) => v !== "\\N" && !shape.test(v))).toEqual([]);
    only("Client", "fullName", /^Client [0-9A-F]{6}$/);
    only("Client", "organization", /^Example /);
    only("Lead", "fullName", /^Lead [0-9A-F]{6}$/);
    only("Lead", "organization", /^Example /);
    only("RepairRequest", "customerName", /^Customer [0-9A-F]{6}$/);
    only("Supplier", "name", /^Supplier \d+$/);
    only("Job", "serialOrImei", /^TEST-SERIAL-/);
  });

  test("still has the shapes worth practising on", () => {
    expect(column(blocks, "Job", "id")).toHaveLength(101);
    const debit = new Map<string, number>();
    const entries = column(blocks, "JournalLine", "journalEntryId");
    const debits = column(blocks, "JournalLine", "debit");
    const credits = column(blocks, "JournalLine", "credit");
    entries.forEach((e, i) => debit.set(e, (debit.get(e) ?? 0) + num(debits[i]) - num(credits[i])));
    expect([...debit.values()].filter((d) => Math.abs(d) > 0.001)).toEqual([]);

    const paid = new Map<string, number>();
    const invoice = column(blocks, "Payment", "invoiceId");
    column(blocks, "Payment", "amount").forEach((a, i) => paid.set(invoice[i], (paid.get(invoice[i]) ?? 0) + num(a)));
    const wrong = column(blocks, "Invoice", "paidAmount").filter((p, i) => num(p) !== (paid.get(column(blocks, "Invoice", "id")[i]) ?? 0));
    expect(wrong).toEqual([]);
  });

  test("has a rule for every filled column, so it can be made again", () => {
    expect(() => makePracticeData(committed)).not.toThrow();
  });
});

describe("making practice data", () => {
  const client = copy("Client", ["id", "fullName", "phone", "organization", "address"], [["cabcdefghij0123456789abcd", "Someone Real", "+256711222333", "A Real Company", "\\N"]]);

  test("replaces what a person typed and the record's id, and leaves empty fields empty", () => {
    const out = makePracticeData(client);
    for (const real of ["Someone", "711222333", "Real Company", "cabcdefghij0123456789abcd"]) expect(out).not.toContain(real);
    expect(column(blocksOf(out), "Client", "address")).toEqual(["\\N"]);
  });

  test("stops at a column nobody has decided about", () => {
    const added = copy("Client", ["id", "fullName", "nickname"], [["cabcdefghij0123456789abcd", "Someone", "Shorty"]]);
    expect(() => makePracticeData(added)).toThrow("Client.nickname");
    const money = copy("Client", ["id", "creditLimit"], [["cabcdefghij0123456789abcd", "250000.00"]]);
    expect(() => makePracticeData(money)).toThrow("Client.creditLimit");
  });

  test("moves linked amounts together, and never leaves them as they were", () => {
    const invoiceId = "cinvoice00000000000000001";
    const sql =
      copy("Invoice", ["id", "totalAmount", "paidAmount"], [[invoiceId, "300000.00", "100000.00"]]) +
      copy("Payment", ["id", "invoiceId", "amount"], [["cpayment00000000000000001", invoiceId, "100000.00"]]);
    for (let i = 0; i < 20; i++) {
      const out = blocksOf(makePracticeData(sql));
      const total = num(column(out, "Invoice", "totalAmount")[0]);
      expect(total).not.toBe(300_000);
      expect(num(column(out, "Invoice", "paidAmount")[0]) * 3).toBe(total);
      expect(column(out, "Payment", "amount")).toEqual(column(out, "Invoice", "paidAmount"));
      expect(column(out, "Payment", "invoiceId")).toEqual(column(out, "Invoice", "id"));
    }
  });
});
