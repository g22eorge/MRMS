import type { Db } from "@/lib/prisma";

/** What every connector tool is given: the one org it serves and the database. */
export type ToolContext = { orgId: string; db: Db; now?: Date };

type JsonSchema = Record<string, unknown>;
export type ToolDef = {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  readOnly: boolean;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
};

export class ToolInputError extends Error {}

/**
 * A tool answer that carries a file. The connector sends `summary` as text and
 * the file as an embedded resource (base64), which a client can save and attach.
 */
export class ToolFileResult {
  constructor(
    readonly summary: unknown,
    readonly file: { filename: string; mimeType: string; data: Buffer },
  ) {}
}
