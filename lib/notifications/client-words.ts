import { prisma } from "@/lib/prisma";

/**
 * The words every system message to a client shares (design review AH, 2026-12-17):
 * "Hi <name>," to open, the portal's status words, and the business's own name
 * on the last line, so a client always knows who wrote.
 */

/** The business a client message is from, as its clients know it; "" when it can't be read. */
export async function businessNameFor(orgId: string | null | undefined): Promise<string> {
  if (!orgId) return "";
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } }).catch(() => null);
  return org?.name?.trim() ?? "";
}

/** The message with the business's name on a line of its own at the end, once. */
export function signedBy(body: string, businessName: string): string {
  const name = businessName.trim();
  const text = body.trimEnd();
  if (!name || text.endsWith(name)) return text;
  return `${text}\n\n${name}`;
}
