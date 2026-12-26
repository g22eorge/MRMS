import { describe, expect, mock, test } from "bun:test";

import type { Db } from "@/lib/prisma";

// No database here: the audit log and the client are stubbed. Every test below
// either needs no data or fails before a query.
mock.module("@/lib/prisma", () => ({ prisma: {} }));
mock.module("@/lib/audit/record", () => ({ recordAudit: async () => true }));

const { connectorAccess, MIN_KEY_LENGTH } = await import("@/lib/claude-connector/access");
const { handleMessage } = await import("@/lib/claude-connector/rpc");
const { parsePriceRows, ToolFileResult, ToolInputError, TOOLS } = await import("@/lib/claude-connector/tools");
const { DOCUMENT_KINDS } = await import("@/lib/claude-connector/documents");
const { parseExpenseArgs } = await import("@/lib/claude-connector/expenses");

const KEY = "k".repeat(MIN_KEY_LENGTH);
const env = { CLAUDE_CONNECTOR_KEY: KEY, CLAUDE_CONNECTOR_ORG_ID: "org_eis_01" };

describe("connectorAccess", () => {
  test("is off when the key or the org is not set", () => {
    expect(connectorAccess(KEY, "care.example", {})).toBeNull();
    expect(connectorAccess(KEY, "care.example", { CLAUDE_CONNECTOR_KEY: KEY })).toBeNull();
  });

  test("refuses a key that is too short to be safe", () => {
    expect(connectorAccess("short", "x", { CLAUDE_CONNECTOR_KEY: "short", CLAUDE_CONNECTOR_ORG_ID: "o" })).toBeNull();
  });

  test("refuses a wrong or missing key", () => {
    expect(connectorAccess(undefined, "x", env)).toBeNull();
    expect(connectorAccess(`${KEY}x`, "x", env)).toBeNull();
    expect(connectorAccess("j".repeat(MIN_KEY_LENGTH), "x", env)).toBeNull();
  });

  test("serves only the configured org, never one from the request", () => {
    expect(connectorAccess(KEY, "anything", env)).toEqual({ orgId: "org_eis_01" });
  });

  test("keeps to one address when a host is set", () => {
    const hostEnv = { ...env, CLAUDE_CONNECTOR_HOST: "care.eagleinfosolutions.com" };
    expect(connectorAccess(KEY, "care.eagleinfosolutions.com", hostEnv)).toEqual({ orgId: "org_eis_01" });
    expect(connectorAccess(KEY, "CARE.eagleinfosolutions.com:443", hostEnv)).toEqual({ orgId: "org_eis_01" });
    expect(connectorAccess(KEY, "app.eagleinfosolutions.com", hostEnv)).toBeNull();
    expect(connectorAccess(KEY, null, hostEnv)).toBeNull();
  });
});

describe("handleMessage", () => {
  const ctx = { orgId: "org_eis_01", db: {} as Db };

  test("initialize answers with tools and the asked protocol", async () => {
    const r = await handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }, ctx);
    expect(r?.result).toMatchObject({ protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "eagle-care" } });
  });

  test("a notification gets no reply", async () => {
    expect(await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, ctx)).toBeNull();
  });

  test("tools/list marks every tool but the five writers as read only", async () => {
    const r = await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, ctx);
    const tools = (r?.result as { tools: { name: string; annotations: { readOnlyHint: boolean } }[] }).tools;
    expect(tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
    const writers = tools.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name);
    expect(writers).toEqual(["import_supplier_prices", "set_lead_status", "add_lead_note", "set_lead_follow_ups", "record_expense"]);
  });

  test("an unknown tool or method is an error", async () => {
    expect((await handleMessage({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "drop_tables" } }, ctx))?.error?.code).toBe(-32602);
    expect((await handleMessage({ jsonrpc: "2.0", id: 4, method: "resources/list" }, ctx))?.error?.code).toBe(-32601);
  });

  test("bad tool input comes back as a tool error, not a crash", async () => {
    const r = await handleMessage(
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "list_leads", arguments: { status: "SOMETHING" } } },
      ctx,
    );
    expect(r?.result).toMatchObject({ isError: true });
  });
});

describe("parsePriceRows", () => {
  test("cleans rows and rounds costs", () => {
    expect(parsePriceRows([{ description: " Dell Latitude 3550 i5 ", sku: " LAT3550 ", unit_cost: "812.456" }])).toEqual([
      { description: "Dell Latitude 3550 i5", sku: "LAT3550", unitCost: 812.46, condition: null, specs: null },
    ]);
  });

  test("keeps a stated condition and specs", () => {
    expect(parsePriceRows([{ description: "iPhone 13", unit_cost: 1850000, condition: "uk used", specs: " 128GB, battery 88% " }])).toEqual([
      { description: "iPhone 13", sku: null, unitCost: 1850000, condition: "UK_USED", specs: "128GB, battery 88%" },
    ]);
  });

  test("refuses empty lists, missing descriptions and bad costs", () => {
    expect(() => parsePriceRows([])).toThrow(ToolInputError);
    expect(() => parsePriceRows([{ unit_cost: 5 }])).toThrow(ToolInputError);
    expect(() => parsePriceRows([{ description: "x", unit_cost: 0 }])).toThrow(ToolInputError);
    expect(() => parsePriceRows([{ description: "x", unit_cost: "abc" }])).toThrow(ToolInputError);
  });
});

type Call = { model: string; op: string; args: unknown };

/** A pretend database that records every call. The lead is in org_eis_01 only. */
type FakeLead = { id: string; fullName: string; status: string };
function fakeDb(
  lead: FakeLead | null,
  admin: { id: string; name: string } | null = { id: "u_george", name: "George" },
  extraLeads: FakeLead[] = [],
) {
  const calls: Call[] = [];
  const model = (name: string, answers: Record<string, unknown> = {}) =>
    new Proxy({}, {
      get: (_t, op: string) => async (args: unknown) => {
        calls.push({ model: name, op, args });
        return op in answers ? answers[op] : {};
      },
    });
  const db: Record<string, unknown> = {
    lead: {
      findFirst: async (args: { where: { id: string; orgId: string } }) => {
        calls.push({ model: "lead", op: "findFirst", args });
        return lead && args.where.id === lead.id && args.where.orgId === "org_eis_01" ? lead : null;
      },
      updateMany: async (args: unknown) => {
        calls.push({ model: "lead", op: "updateMany", args });
        return { count: 1 };
      },
      findMany: async (args: { where: { id: { in: string[] }; orgId: string } }) => {
        calls.push({ model: "lead", op: "findMany", args });
        return [lead, ...extraLeads].filter((l) => l && args.where.orgId === "org_eis_01" && args.where.id.in.includes(l.id));
      },
    },
    user: model("user", { findFirst: admin }),
    leadActivity: model("leadActivity"),
  };
  db.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => fn(db);
  return { db: db as unknown as Db, calls };
}

const tool = (name: string) => TOOLS.find((t) => t.name === name)!;
const LEAD = { id: "lead_1", fullName: "Example Trust, Peter", status: "NEW" };

describe("set_lead_status", () => {
  test("refuses a missing id or an unknown status before reading anything", async () => {
    const { db, calls } = fakeDb(LEAD);
    await expect(tool("set_lead_status").run({ status: "CONTACTED" }, { orgId: "org_eis_01", db })).rejects.toThrow(ToolInputError);
    await expect(tool("set_lead_status").run({ id: "lead_1", status: "DONE" }, { orgId: "org_eis_01", db })).rejects.toThrow(ToolInputError);
    await expect(tool("set_lead_status").run({ id: "lead_1" }, { orgId: "org_eis_01", db })).rejects.toThrow(ToolInputError);
    expect(calls).toEqual([]);
  });

  test("never reaches a lead of another org", async () => {
    const { db, calls } = fakeDb(LEAD);
    await expect(tool("set_lead_status").run({ id: "lead_1", status: "CONTACTED" }, { orgId: "org_other", db })).rejects.toThrow("No lead");
    expect(calls.some((c) => c.op !== "findFirst")).toBe(false);
  });

  test("sets the status, scoped to the org, and records who and why", async () => {
    const { db, calls } = fakeDb(LEAD);
    const out = await tool("set_lead_status").run(
      { id: "lead_1", status: "contacted", note: "Follow up sent on WhatsApp 19 Dec" },
      { orgId: "org_eis_01", db },
    );
    expect(out).toMatchObject({ previousStatus: "NEW", status: "CONTACTED", recordedUnder: "George" });
    const update = calls.find((c) => c.model === "lead" && c.op === "updateMany")!.args as { where: unknown; data: Record<string, unknown> };
    expect(update.where).toEqual({ id: "lead_1", orgId: "org_eis_01" });
    expect(update.data).toEqual({ status: "CONTACTED", convertedAt: null, closedAt: null, lostReason: null });
    const activity = calls.find((c) => c.model === "leadActivity")!.args as { data: Record<string, unknown> };
    expect(activity.data).toEqual({
      leadId: "lead_1", userId: "u_george", type: "STATUS_CHANGE", note: "Follow up sent on WhatsApp 19 Dec (via Claude)",
    });
  });

  test("stops when the org has no active administrator", async () => {
    const { db } = fakeDb(LEAD, null);
    await expect(tool("set_lead_status").run({ id: "lead_1", status: "CONTACTED" }, { orgId: "org_eis_01", db })).rejects.toThrow(ToolInputError);
  });
});

describe("add_lead_note", () => {
  test("refuses an empty note or an unknown type", async () => {
    const { db, calls } = fakeDb(LEAD);
    await expect(tool("add_lead_note").run({ id: "lead_1", note: "  " }, { orgId: "org_eis_01", db })).rejects.toThrow(ToolInputError);
    await expect(tool("add_lead_note").run({ id: "lead_1", note: "x", type: "STATUS_CHANGE" }, { orgId: "org_eis_01", db })).rejects.toThrow(ToolInputError);
    expect(calls).toEqual([]);
  });

  test("adds a note and leaves the lead itself alone", async () => {
    const { db, calls } = fakeDb(LEAD);
    const out = await tool("add_lead_note").run({ id: "lead_1", note: "Email sent 19 Dec", type: "email" }, { orgId: "org_eis_01", db });
    expect(out).toMatchObject({ type: "EMAIL", note: "Email sent 19 Dec (via Claude)" });
    expect(calls.some((c) => c.model === "lead" && c.op !== "findFirst")).toBe(false);
    const activity = calls.find((c) => c.model === "leadActivity")!.args as { data: Record<string, unknown> };
    expect(activity.data).toEqual({ leadId: "lead_1", userId: "u_george", type: "EMAIL", note: "Email sent 19 Dec (via Claude)" });
  });
});

describe("set_lead_follow_ups", () => {
  const NOW = new Date("2026-12-20T10:00:00Z"); // a Sunday
  const ctx = (db: Db, orgId = "org_eis_01") => ({ orgId, db, now: NOW });
  const OTHERS = [
    { id: "lead_2", fullName: "Example School", status: "CONTACTED" },
    { id: "lead_3", fullName: "Example Clinic", status: "STALE" },
    { id: "lead_won", fullName: "Done Deal", status: "WON" },
  ];

  test("refuses unclear input before reading anything", async () => {
    const { db, calls } = fakeDb(LEAD, undefined, OTHERS);
    const run = (args: Record<string, unknown>) => tool("set_lead_follow_ups").run(args, ctx(db));
    await expect(run({})).rejects.toThrow(ToolInputError);
    await expect(run({ ids: ["lead_1"], per_day: 4 })).rejects.toThrow("start");
    await expect(run({ ids: ["lead_1"], start: "2026-12-19", per_day: 4 })).rejects.toThrow("passed");
    await expect(run({ ids: ["lead_1"], start: "2026-12-21", per_day: 0 })).rejects.toThrow("per_day");
    await expect(run({ items: [{ id: "lead_1", date: "2026-12-21" }], ids: ["lead_1"] })).rejects.toThrow("not both");
    expect(calls).toEqual([]);
  });

  test("spreads ids over working days, skipping Sunday and Christmas, and notes each lead", async () => {
    const { db, calls } = fakeDb(LEAD, undefined, OTHERS);
    const out = (await tool("set_lead_follow_ups").run(
      { ids: ["lead_1", "lead_2", "lead_3", "lead_won", "lead_gone"], start: "2026-12-24", per_day: 2 },
      ctx(db),
    )) as { set: Array<{ id: string; followUpOn: string }>; skipped: Array<{ id: string }> };
    // Thu 24 Dec: two. Fri 25 and Sat 26 are holidays, Sun 27 is Sunday: Mon 28 Dec next.
    expect(out.set.map((s) => [s.id, s.followUpOn])).toEqual([
      ["lead_1", "2026-12-24"], ["lead_2", "2026-12-24"], ["lead_3", "2026-12-28"],
    ]);
    expect(out.skipped.map((s) => s.id)).toEqual(["lead_won", "lead_gone"]);
    const updates = calls.filter((c) => c.model === "lead" && c.op === "updateMany").map((c) => c.args);
    expect(updates[0]).toEqual({ where: { id: "lead_1", orgId: "org_eis_01" }, data: { followUpAt: new Date("2026-12-24T09:00:00.000Z") } });
    expect(updates).toHaveLength(3);
    const notes = calls.filter((c) => c.model === "leadActivity").map((c) => (c.args as { data: { note: string } }).data.note);
    expect(notes[0]).toBe("Follow-up set for 2026-12-24 (via Claude)");
  });

  test("takes one date per lead and skips a past or unreadable one", async () => {
    const { db, calls } = fakeDb(LEAD, undefined, OTHERS);
    const out = (await tool("set_lead_follow_ups").run(
      { items: [{ id: "lead_1", date: "05/01/2027" }, { id: "lead_2", date: "2026-12-01" }, { id: "lead_3", date: "soon" }] },
      ctx(db),
    )) as { set: Array<{ id: string; followUpOn: string }>; skipped: Array<{ id: string; reason: string }> };
    expect(out.set).toEqual([{ id: "lead_1", name: "Example Trust, Peter", followUpOn: "2027-01-05" }]);
    expect(out.skipped).toEqual([
      { id: "lead_2", reason: "The date has passed." },
      { id: "lead_3", reason: "The date is not a date." },
    ]);
    expect(calls.filter((c) => c.op === "updateMany")).toHaveLength(1);
  });

  test("never reaches a lead of another org", async () => {
    const { db, calls } = fakeDb(LEAD, undefined, OTHERS);
    const out = (await tool("set_lead_follow_ups").run({ items: [{ id: "lead_1", date: "2027-01-05" }] }, ctx(db, "org_other"))) as {
      set: unknown[];
    };
    expect(out.set).toEqual([]);
    expect(calls.some((c) => c.op === "updateMany")).toBe(false);
  });
});

describe("get_document", () => {

  test("lists every kind of document care makes", () => {
    expect(tool("get_document").inputSchema).toMatchObject({ properties: { kind: { enum: DOCUMENT_KINDS } } });
    expect(DOCUMENT_KINDS).toHaveLength(16);
  });

  test("refuses an unknown kind or a missing ref before reading anything", async () => {
    const { db, calls } = fakeDb(LEAD);
    await expect(tool("get_document").run({ kind: "passport", ref: "x" }, { orgId: "org_eis_01", db })).rejects.toThrow(ToolInputError);
    await expect(tool("get_document").run({ kind: "invoice" }, { orgId: "org_eis_01", db })).rejects.toThrow(ToolInputError);
    expect(calls).toEqual([]);
  });

  test("looks a document up by number or id, in the connector's org only", async () => {
    const seen: unknown[] = [];
    const db = {
      invoice: {
        findFirst: async (args: unknown) => {
          seen.push(args);
          return null;
        },
      },
    } as unknown as Db;
    await expect(tool("get_document").run({ kind: "invoice", ref: "EIS/INV/2026/12/0018" }, { orgId: "org_eis_01", db })).rejects.toThrow("No invoice");
    expect(seen).toEqual([
      { where: { orgId: "org_eis_01", OR: [{ id: "EIS/INV/2026/12/0018" }, { invoiceNumber: "EIS/INV/2026/12/0018" }] }, select: { id: true } },
    ]);
  });

  test("never issues a repair quotation that care has not issued", async () => {
    const db = {
      job: { findFirst: async () => ({ id: "job_1", quotationNumber: null, quotedAt: null }) },
      organization: { findUnique: async () => ({ name: "Eagle", baseCurrency: "UGX" }) },
      user: { findFirst: async () => ({ id: "u_george", name: "George" }) },
    } as unknown as Db;
    await expect(tool("get_document").run({ kind: "repair_quotation", ref: "JOB-1" }, { orgId: "org_eis_01", db })).rejects.toThrow("not been issued");
  });
});

describe("a tool answer with a file", () => {
  test("goes out as text plus an embedded PDF resource", async () => {
    const fake = {
      name: "fake_file",
      description: "test only",
      inputSchema: { type: "object" },
      readOnly: true,
      run: async () => new ToolFileResult({ filename: "a.pdf" }, { filename: "a.pdf", mimeType: "application/pdf", data: Buffer.from("%PDF-1") }),
    };
    TOOLS.push(fake);
    try {
      const r = await handleMessage({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "fake_file" } }, { orgId: "org_eis_01", db: {} as Db });
      expect(r?.result).toEqual({
        content: [
          { type: "text", text: JSON.stringify({ filename: "a.pdf" }) },
          { type: "resource", resource: { uri: "care-document:///a.pdf", mimeType: "application/pdf", blob: Buffer.from("%PDF-1").toString("base64") } },
        ],
        isError: false,
      });
    } finally {
      TOOLS.pop();
    }
  });
});

describe("record_expense input", () => {
  const opts = { todayKey: "2026-12-19", baseCurrency: "UGX", supportedCurrencies: ["UGX", "USD"] };

  test("a paid expense needs where the money came from, and is paid today unless dated", () => {
    expect(parseExpenseArgs({ description: " Boda to Kololo ", amount: 10000, category: "travel", paid_from: "mobile money" }, opts)).toEqual({
      description: "Boda to Kololo", amount: 10000, category: "TRAVEL", method: "MOBILE_MONEY", paidOn: "2026-12-19",
      currency: "UGX", exchangeRateToBase: null, reference: null, notes: null,
    });
    expect(() => parseExpenseArgs({ description: "Boda", amount: 10000, category: "TRAVEL" }, opts)).toThrow(ToolInputError);
    expect(parseExpenseArgs({ description: "Rent", amount: 500000, category: "RENT", paid_from: "bank", paid_on: "2026-12-01" }, opts))
      .toMatchObject({ method: "BANK_TRANSFER", paidOn: "2026-12-01" });
  });

  test("an owed expense has no payment", () => {
    expect(parseExpenseArgs({ description: "Umeme bill", amount: 80000, category: "UTILITIES", owed: true }, opts)).toMatchObject({ method: null, paidOn: null });
  });

  test("refuses bad amounts, categories, future dates and a foreign currency with no rate", () => {
    expect(() => parseExpenseArgs({ description: "x", amount: 0, category: "OTHER", paid_from: "cash" }, opts)).toThrow(ToolInputError);
    expect(() => parseExpenseArgs({ description: "x", amount: 5, category: "FOOD", paid_from: "cash" }, opts)).toThrow(ToolInputError);
    expect(() => parseExpenseArgs({ description: "x", amount: 5, category: "OTHER", paid_from: "cash", paid_on: "2026-12-20" }, opts)).toThrow(ToolInputError);
    expect(() => parseExpenseArgs({ description: "x", amount: 5, category: "OTHER", paid_from: "cash", currency: "USD" }, opts)).toThrow(ToolInputError);
    expect(() => parseExpenseArgs({ description: "x", amount: 5, category: "OTHER", paid_from: "cash", currency: "EUR", exchange_rate_to_base: 4000 }, opts)).toThrow(ToolInputError);
    expect(parseExpenseArgs({ description: "x", amount: 5, category: "OTHER", paid_from: "cash", currency: "usd", exchange_rate_to_base: 3700 }, opts))
      .toMatchObject({ currency: "USD", exchangeRateToBase: 3700 });
  });
});
