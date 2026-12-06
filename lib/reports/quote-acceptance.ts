/**
 * How many quotations reached a client, and how many of those were accepted.
 *
 * A draft has not been sent to anyone, so it cannot have been accepted or
 * turned down; counting it in the divisor made a business that drafts a lot
 * look as if its clients said no. A void quotation was withdrawn, so it is
 * left out as well. Everything else (sent, accepted, rejected, expired) was
 * in front of a client.
 */
export type QuoteAcceptance = {
  /** Quotations a client received: sent, accepted, rejected or expired. */
  sent: number;
  accepted: number;
  expired: number;
  /** Accepted as a whole percentage of sent; null when none were sent. */
  ratePct: number | null;
};

const REACHED_CLIENT = ["SENT", "ACCEPTED", "REJECTED", "EXPIRED"] as const;

export function quoteAcceptance(countByStatus: Iterable<readonly [string, number]>): QuoteAcceptance {
  const counts = new Map<string, number>();
  for (const [status, count] of countByStatus) counts.set(status, (counts.get(status) ?? 0) + count);
  const sent = REACHED_CLIENT.reduce((sum, status) => sum + (counts.get(status) ?? 0), 0);
  const accepted = counts.get("ACCEPTED") ?? 0;
  return {
    sent,
    accepted,
    expired: counts.get("EXPIRED") ?? 0,
    ratePct: sent > 0 ? Math.round((accepted / sent) * 100) : null,
  };
}
