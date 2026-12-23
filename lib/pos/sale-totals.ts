import { computeLinesVat } from "@/lib/commercial/vat";
import { syncSalePaymentState } from "@/lib/commercial/payment-sync";
import { normalizeCurrency, roundMoney } from "@/lib/currency";
import type { TxClient } from "@/lib/prisma";

/** A till sale's subtotal, discount, VAT and total from its lines. */
export async function recalcSaleTotals(
  tx: TxClient,
  saleId: string,
  orgId: string,
  overrideTaxApplicable?: boolean,
) {
  const items = await tx.saleItem.findMany({ where: { saleId, sale: { orgId } }, select: { partId: true, lineTotal: true } });
  const subtotal = items.reduce((sum, it) => sum + (it.lineTotal ?? 0), 0);
  const current = await tx.sale.findFirst({ where: { id: saleId, orgId }, select: { discountAmount: true, currency: true, taxApplicable: true } });
  const currency = normalizeCurrency(current?.currency, "UGX");
  // VAT config on the same transaction connection. Missing branding keeps
  // checkout on VAT off / exclusive / 18%.
  let vatDefaultApplicable = false;
  let vatRatePercent = 18;
  let vatInclusive = false;
  const branding =
    (await tx.documentBrandingSettings.findFirst({
      where: { OR: [{ id: orgId }, { orgId }] },
      select: { vatDefaultApplicable: true, vatRatePercent: true, vatInclusive: true },
    })) ??
    (await tx.documentBrandingSettings.findFirst({
      where: { id: "singleton" },
      select: { vatDefaultApplicable: true, vatRatePercent: true, vatInclusive: true },
    }));
  if (branding) {
    vatDefaultApplicable = Boolean(branding.vatDefaultApplicable);
    const rate = Number(branding.vatRatePercent);
    if (Number.isFinite(rate)) vatRatePercent = rate;
    vatInclusive = Boolean(branding.vatInclusive);
  }
  const taxApplicable = overrideTaxApplicable ?? current?.taxApplicable ?? vatDefaultApplicable;
  const discountAmount = Math.max(0, Math.min(current?.discountAmount ?? 0, subtotal));
  // Per-product tax: tax each line at its product's rate (exempt lines at 0),
  // falling back to the org rate when a product has no rate. Custom lines (no
  // linked product) stay taxable at the org rate, matching prior behaviour.
  const partIds = [...new Set(items.map((it) => it.partId).filter((id): id is string => Boolean(id)))];
  const taxParts = partIds.length
    ? await tx.part.findMany({ where: { id: { in: partIds }, orgId }, select: { id: true, taxable: true, taxRate: true } })
    : [];
  const taxByPart = new Map(taxParts.map((p) => [p.id, p]));
  const vatLines = items.map((it) => {
    const part = it.partId ? taxByPart.get(it.partId) : undefined;
    return {
      base: it.lineTotal ?? 0,
      taxable: part ? part.taxable : true,
      ratePercent: part?.taxRate ?? null,
    };
  });
  const raw = computeLinesVat(vatLines, {
    applicable: taxApplicable,
    defaultRatePercent: vatRatePercent,
    inclusive: vatInclusive,
    discountAmount,
  });
  // Round to the currency's minor unit so zero-decimal (UGX) totals stay payable.
  const vatAmount = roundMoney(raw.vatAmount, currency);
  const totalAmount = roundMoney(raw.totalAmount, currency);

  await tx.sale.updateMany({
    where: { id: saleId, orgId },
    data: {
      subtotal,
      discountAmount,
      vatAmount,
      taxApplicable,
      totalAmount,
    },
  });
  await syncSalePaymentState(tx, { orgId, saleId });
}
