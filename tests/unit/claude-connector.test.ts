import { describe, expect, mock, test } from "bun:test";

import type { Db } from "@/lib/prisma";

// No database here: the audit log and the client are stubbed. Every test below
// either needs no data or fails before a query.
mock.module("@/lib/prisma", () => ({ prisma: {} }));
mock.module("@/lib/audit/record", () => ({ recordAudit: async () => true }));

const { connectorAccess, MIN_KEY_LENGTH } = await import("@/lib/claude-connector/access");
const { handleMessage } = await import("@/lib/claude-connector/rpc");
const { parsePriceRows, ToolInputError, TOOLS } = await import("@/lib/claude-connector/tools");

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

  test("tools/list marks every tool but the price import as read only", async () => {
    const r = await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, ctx);
    const tools = (r?.result as { tools: { name: string; annotations: { readOnlyHint: boolean } }[] }).tools;
    expect(tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
    const writers = tools.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name);
    expect(writers).toEqual(["import_supplier_prices"]);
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
