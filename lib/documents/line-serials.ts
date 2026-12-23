import { prisma } from "@/lib/prisma";

/** "Phone (S/N 1234, 1235)": how the units sold print on a line, for the client's warranty. */
export function withSerials(description: string, serials: readonly string[]): string {
  return serials.length ? `${description} (S/N ${serials.join(", ")})` : description;
}

/** The serial numbers sold on each invoice line. */
export async function serialsByInvoiceLine(orgId: string, lineIds: string[]): Promise<Map<string, string[]>> {
  const units = await prisma.itemSerial.findMany({
    where: { orgId, invoiceLineId: { in: lineIds } },
    select: { invoiceLineId: true, serial: true },
    orderBy: { serial: "asc" },
  });
  const byLine = new Map<string, string[]>();
  for (const unit of units) if (unit.invoiceLineId) byLine.set(unit.invoiceLineId, [...(byLine.get(unit.invoiceLineId) ?? []), unit.serial]);
  return byLine;
}
