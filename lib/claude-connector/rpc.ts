import { recordAudit } from "@/lib/audit/record";
import type { Db } from "@/lib/prisma";

import { findTool, ToolFileResult, ToolInputError, TOOLS } from "./tools";

/**
 * A small Model Context Protocol server over JSON-RPC: initialize, ping,
 * tools/list and tools/call. Answers are plain JSON (no event stream), which
 * the Streamable HTTP transport allows.
 */
export const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];

type RpcMessage = { jsonrpc?: string; id?: string | number | null; method?: unknown; params?: unknown };
type RpcReply = { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

const INSTRUCTIONS =
  "Eagle Info Solutions care system. Read leads, repair jobs, quotations, unpaid invoices, Eagle's own stock and supplier prices. " +
  "Offer Eagle's own stock first, then supplier prices; supplier prices older than 30 days are unconfirmed, so check availability before quoting. " +
  "get_document returns care's documents (quotations, invoices, receipts, reports, statements, purchasing documents and more) as PDF files; list_documents finds them. " +
  "The only writes are import_supplier_prices, set_lead_status, add_lead_note and record_expense.";

const reply = (id: RpcMessage["id"], result: unknown): RpcReply => ({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: RpcMessage["id"], code: number, message: string): RpcReply => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export async function handleMessage(msg: RpcMessage, ctx: { orgId: string; db: Db }): Promise<RpcReply | null> {
  if (!msg || typeof msg !== "object" || typeof msg.method !== "string") {
    return fail(msg?.id, -32600, "Invalid request");
  }
  const isNotification = msg.id === undefined;
  const params = (msg.params ?? {}) as Record<string, unknown>;

  switch (msg.method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return reply(msg.id, {
        protocolVersion: SUPPORTED_PROTOCOLS.includes(asked) ? asked : SUPPORTED_PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "eagle-care", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return isNotification ? null : reply(msg.id, {});
    case "tools/list":
      return reply(msg.id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { readOnlyHint: t.readOnly, destructiveHint: false, openWorldHint: false },
        })),
      });
    case "tools/call": {
      const tool = findTool(params.name);
      if (!tool) return fail(msg.id, -32602, `Unknown tool: ${String(params.name)}`);
      const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, unknown>;
      try {
        const data = await tool.run(args, ctx);
        if (tool.readOnly) {
          await recordAudit({
            orgId: ctx.orgId,
            entityType: "ClaudeConnector",
            entityId: tool.name,
            action: "CLAUDE_READ",
            summary: `Claude connector read ${tool.name}`,
            after: { arguments: args },
          }).catch(() => false);
        }
        if (data instanceof ToolFileResult) {
          return reply(msg.id, {
            content: [
              { type: "text", text: JSON.stringify(data.summary) },
              {
                type: "resource",
                resource: {
                  uri: `care-document:///${encodeURIComponent(data.file.filename)}`,
                  mimeType: data.file.mimeType,
                  blob: data.file.data.toString("base64"),
                },
              },
            ],
            isError: false,
          });
        }
        return reply(msg.id, { content: [{ type: "text", text: JSON.stringify(data) }], isError: false });
      } catch (err) {
        const message = err instanceof ToolInputError ? err.message : "The care system could not answer this request.";
        if (!(err instanceof ToolInputError)) console.error(`[claude-connector] ${tool.name} failed`, err);
        return reply(msg.id, { content: [{ type: "text", text: message }], isError: true });
      }
    }
    default:
      if (isNotification) return null;
      return fail(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}
