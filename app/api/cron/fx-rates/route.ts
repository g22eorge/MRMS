import { NextRequest, NextResponse } from "next/server";

import { assertCronAuthorized } from "@/lib/cron-auth";
import { parseSupportedCurrencies } from "@/lib/currency";
import { refreshReferenceRates } from "@/lib/currency/reference-rate";
import { CURRENCY as BILLING_CURRENCY } from "@/lib/pesapal";
import { prisma } from "@/lib/prisma";
import { recordErrorEvent } from "@/lib/error-events";

export const dynamic = "force-dynamic";

/**
 * Refresh the published reference rates used to monitor transfer cost.
 *
 * These rates never post and never convert. They exist so a transfer settled at
 * 3,850 can be shown as sitting 4% above the published rate, which is what
 * identifies an expensive channel — the books themselves always use what the
 * bank statement showed.
 *
 * Pairs are discovered from the currencies actually present on supplier bills
 * and the ones the business has switched on, so a business buying in AED and
 * RMB fetches two and not the whole table. An organisation that works only in
 * the billing currency fetches nothing.
 *
 * Daily is deliberate. A rate used for comparison does not need to be live, and
 * a monitoring feature must never be a reason the system is slower or less
 * reliable than it was without it.
 */
export async function GET(request: NextRequest) {
  const authError = assertCronAuthorized(request);
  if (authError) return authError;

  try {
    const orgs = await prisma.organization.findMany({ select: { id: true, baseCurrency: true, supportedCurrencies: true } });
    const summary: Array<{ orgId: string; pairs: number; ok: number; failed: number }> = [];
    // The same pair is wanted by many organisations; each is fetched once a run.
    const done = new Map<string, Awaited<ReturnType<typeof refreshReferenceRates>>[number]>();

    for (const org of orgs) {
      const quote = (org.baseCurrency ?? "UGX").toUpperCase();
      // Currencies this org has bought in, plus the others it has switched on
      // (Settings, Currencies), so a record with no rate can be shown a guide.
      const bills = await prisma.supplierBill
        .findMany({ where: { orgId: org.id, currency: { not: quote } }, select: { currency: true }, distinct: ["currency"] })
        .catch(() => []);
      const bases = [
        ...new Set([
          ...bills.map((b) => b.currency.toUpperCase()),
          ...parseSupportedCurrencies(org.supportedCurrencies, quote).filter((code) => code !== quote),
        ]),
      ];

      const results: Array<Awaited<ReturnType<typeof refreshReferenceRates>>[number]> = [];
      const wanted = bases.map((base) => ({ base, quote }));
      // Plans are charged in the billing currency; a business whose books are
      // in another one is shown an estimate, which needs this pair.
      if (quote !== BILLING_CURRENCY) wanted.push({ base: quote, quote: BILLING_CURRENCY });
      if (wanted.length === 0) continue;

      for (const pair of wanted) {
        const key = `${pair.base}>${pair.quote}`;
        let result = done.get(key);
        if (!result) {
          [result] = await refreshReferenceRates({ quote: pair.quote, bases: [pair.base] });
          if (!result) continue;
          done.set(key, result);
        }
        results.push(result);
      }

      summary.push({
        orgId: org.id,
        pairs: results.length,
        ok: results.filter((r) => r.ok).length,
        failed: results.filter((r) => !r.ok).length,
      });
      for (const r of results.filter((x) => !x.ok)) {
        console.warn(`[cron/fx-rates] ${r.base}->${r.quote}: ${r.error}`);
      }
    }

    return NextResponse.json({ organisations: summary.length, summary });
  } catch (err) {
    console.error("[cron/fx-rates] error:", err);
    // Logged where the platform health page shows it, not only to the container (owner, 2026-12-20).
    await recordErrorEvent(err, { route: "/api/cron/fx-rates", kind: "cron" }).catch(() => {});
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
