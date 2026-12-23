import { renderToBuffer } from "@react-pdf/renderer";
import { NextRequest } from "next/server";
import { createElement } from "react";

import { formatMoney } from "@/lib/currency";
import { code128 } from "@/lib/inventory/code128";
import { assertModule } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";
import { ItemLabelsDocument, type ItemLabel } from "@/lib/pdf/ItemLabelsDocument";
import { pdfAttachmentResponse, pdfGenerationErrorResponse, pdfInline } from "@/lib/pdf/pdf-response";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

const MOST = 480;

/** Barcode labels for items: `item` (repeatable) with `count` each, on a sheet or a roll. */
export async function GET(req: NextRequest) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "INVENTORY");
  if (!can.manageInventory(user)) return pdfGenerationErrorResponse("Forbidden", 403);

  const params = req.nextUrl.searchParams;
  const ids = [...new Set(params.getAll("item"))].slice(0, 200);
  const count = Math.min(MOST, Math.max(1, Math.floor(Number(params.get("count") ?? 1)) || 1));
  const paper = params.get("paper") === "roll" ? "roll" : "sheet";
  const withPrice = params.get("price") !== "0";
  // A carton's label carries the carton's own barcode.
  const pack = params.get("pack") === "1";

  const parts = await prisma.part.findMany({
    where: { orgId, id: { in: ids } },
    orderBy: { name: "asc" },
    select: { name: true, sku: true, barcode: true, sellingPrice: true, packBarcode: true, packName: true, packSize: true },
  });
  if (!parts.length) return pdfGenerationErrorResponse("Not found", 404);
  if (parts.length * count > MOST) return pdfGenerationErrorResponse(`Print up to ${MOST} labels at a time.`, 409);

  const labels: ItemLabel[] = [];
  for (const part of parts) {
    const code = pack ? part.packBarcode : part.barcode ?? part.sku;
    if (!code) return pdfGenerationErrorResponse(`${part.name} has no pack barcode.`, 409);
    if (!code128(code)) return pdfGenerationErrorResponse(`The code of ${part.name} has a letter that cannot be printed as a barcode.`, 409);
    const label: ItemLabel = {
      name: pack ? `${part.name}, ${(part.packName || "pack").toLowerCase()} of ${part.packSize}` : part.name,
      code,
      price: withPrice && !pack && part.sellingPrice != null ? formatMoney(part.sellingPrice, org.baseCurrency) : null,
    };
    for (let i = 0; i < count; i++) labels.push(label);
  }
  const buffer = await renderToBuffer(createElement(ItemLabelsDocument, { labels, paper }) as Parameters<typeof renderToBuffer>[0]);
  return pdfAttachmentResponse(buffer, "labels.pdf", pdfInline(params));
}
