import { tidyClientNames } from "@/lib/names/tidy";
import type { TxClient } from "@/lib/prisma";

/**
 * What accepting a quotation means, wherever it happens: by the Accept
 * button, or by converting it to an invoice (converting is accepting; owner
 * 2026-12-07). The quotation is ACCEPTED, its lead is WON once (the win date
 * is not moved by a second acceptance), and a lead with no customer yet gets
 * one: an existing client with the same phone, or a new client from the
 * lead's details. The client goes on the lead and the quotation, so the
 * invoice raised from it has a customer to send to.
 */

/** The lead's client: the one it has, one with its phone, or a new one. */
export async function clientForLead(tx: TxClient, orgId: string, leadId: string): Promise<string | null> {
  const lead = await tx.lead.findFirst({
    where: { id: leadId, orgId },
    select: { clientId: true, fullName: true, phone: true, email: true, organization: true },
  });
  if (!lead) return null;
  if (lead.clientId) return lead.clientId;
  const phone = lead.phone?.trim();
  if (!phone) return null;
  const existing = await tx.client.findFirst({ where: { orgId, phone }, select: { id: true } });
  const clientId = existing?.id ?? (await tx.client.create({
    data: { orgId, ...tidyClientNames(lead), phone, email: lead.email },
    select: { id: true },
  })).id;
  await tx.lead.updateMany({ where: { id: leadId, orgId }, data: { clientId } });
  return clientId;
}

/**
 * Mark a quotation accepted, win its lead and settle its customer. Returns
 * the quotation's client, which may be newly found or made from the lead.
 */
export async function acceptQuotation(
  tx: TxClient,
  params: { orgId: string; quotationId: string; actorId: string; via: "accept" | "convert"; now?: Date },
): Promise<{ clientId: string | null }> {
  const { orgId, quotationId, actorId } = params;
  const now = params.now ?? new Date();
  const quotation = await tx.quotation.findFirst({
    where: { id: quotationId, orgId },
    select: { status: true, clientId: true, leadId: true },
  });
  if (!quotation) return { clientId: null };

  const clientId = quotation.clientId ?? (quotation.leadId ? await clientForLead(tx, orgId, quotation.leadId) : null);
  await tx.quotation.updateMany({
    where: { id: quotationId, orgId },
    data: {
      ...(quotation.status === "ACCEPTED" ? {} : { status: "ACCEPTED", acceptedAt: now, approvedById: actorId }),
      ...(clientId && !quotation.clientId ? { clientId } : {}),
    },
  });

  if (quotation.leadId) {
    const won = await tx.lead.updateMany({
      where: { id: quotation.leadId, orgId, status: { not: "WON" } },
      data: { status: "WON", convertedAt: now, closedAt: null, lostReason: null },
    });
    if (won.count > 0) {
      await tx.leadActivity.create({
        data: {
          leadId: quotation.leadId,
          userId: actorId,
          type: "STATUS_CHANGE",
          note: params.via === "convert" ? "Quotation converted to an invoice" : "Quotation accepted",
        },
      });
    }
  }
  return { clientId };
}
