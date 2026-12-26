/**
 * WhatsApp renewal / send-health assessment for an org.
 *
 * The system has no subscription monitor: Meta never exposes "this WhatsApp
 * account needs renewing" as a field. What it does expose is send failures —
 * each one lands in the outbox with a Meta error code and message. This module
 * turns that trail into a plain verdict for the settings screen so an admin can
 * tell, in the system, that the WhatsApp connection needs attention (payment,
 * verification, token) rather than discovering it weeks later from a client.
 */
import { isOneMessageError, metaErrorCodeFromText, oneMessageWords, whatsAppAccountFault } from "@/lib/notifications/meta-error";
import { ASKED_TO_STOP } from "@/lib/notifications/whatsapp-opt-out-rules";
import { whatsappKey } from "@/lib/campaigns/rules";
import { prisma } from "@/lib/prisma";
import {
  whatsappConfigSummaryForOrg,
  whatsappHealthCheckForOrg,
} from "@/lib/notifications/whatsapp";

export type WhatsAppRenewalStatus = "ok" | "attention" | "broken";

export type WhatsAppRenewalAssessment = {
  status: WhatsAppRenewalStatus;
  /** Present only when there is something to say. */
  headline: string | null;
  detail: string | null;
  /** Meta error codes (without the `API_ERROR_` prefix) seen on recent failures. */
  metaCodes: string[];
  /** The most recent failure's raw error text, for the admin to read. */
  sampleError: string | null;
  /** The clients a message did not reach, newest first, one line each. */
  notReached: { who: string; why: string }[];
  latestFailureAt: Date | null;
  /** WhatsApp outbox rows in FAILED or DEAD in the lookback window. */
  failures: number;
  /** Offer to connect the number: Meta says it is not, or nothing has gone out to show that it is. */
  offerConnect: boolean;
};

/** How far back to scan the outbox for send failures. */
const LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;
/** One client who could not be reached is news for a few days, then only a line in the outbox. */
const ONE_MESSAGE_MS = 3 * 24 * 60 * 60 * 1000;
/** How many of them the warning names. */
const NAMED = 3;

type Person = { fullName: string; phone: string | null } | null | undefined;

type SendRow = {
  status: string;
  lastErrorCode: string | null;
  lastError: string | null;
  lastAttemptAt: Date | null;
  sentAt?: Date | null;
  metaTemplateName?: string | null;
  providerDeliveryStatus?: string | null;
  providerDeliveryErrorCode?: string | null;
  providerDeliveryError?: string | null;
  to?: string;
  client?: Person;
  job?: { client: Person } | null;
  invoice?: { client: Person } | null;
};

type Failure = { code: string | null; error: string | null; at: Date | null; who: string | null };

/** "Kenneth, 0772741700". A message about a job can go to staff, so the name is used only with its own number. */
function whoFor(row: SendRow): string | null {
  if (!row.to) return null;
  const key = whatsappKey(row.to);
  const person = [row.client, row.job?.client, row.invoice?.client].find((p) => p && key && whatsappKey(p.phone) === key);
  return person ? `${person.fullName}, ${row.to}` : row.to;
}

/**
 * The failures among these rows. Meta refuses some messages at once, and
 * accepts others only to report later, by webhook, that they were not
 * delivered: a payment problem arrives that second way, on a row that still
 * reads SENT. A row that was never tried (withdrawn, or the client asked for
 * no messages) did not fail.
 */
function failuresIn(rows: SendRow[]): Failure[] {
  return rows.flatMap((r) => {
    if ((r.status === "FAILED" || r.status === "DEAD") && r.lastAttemptAt && r.lastError !== ASKED_TO_STOP) {
      const saved = (r.lastErrorCode ?? "").replace(/^API_ERROR_/, "");
      return [{ code: /^\d+$/.test(saved) ? saved : metaErrorCodeFromText(r.lastError), error: r.lastError, at: r.lastAttemptAt, who: whoFor(r) }];
    }
    if (r.status === "SENT" && r.providerDeliveryStatus?.toLowerCase() === "failed") {
      const code = r.providerDeliveryErrorCode ?? metaErrorCodeFromText(r.providerDeliveryError);
      return [{ code, error: r.providerDeliveryError ?? null, at: r.lastAttemptAt ?? r.sentAt ?? null, who: whoFor(r) }];
    }
    return [];
  });
}

/**
 * The fault that is stopping messages now: the newest one that nothing has
 * gone out after. Without that, a banner stayed up for two weeks after the
 * account was fixed. Free replies still go while a card is refused, so only
 * an approved message going out clears a payment fault.
 */
function currentFault(rows: SendRow[], failures: Failure[]): { fault: { kind?: string; headline: string; detail: string }; failure: Failure } | null {
  const lastGood = (approvedOnly: boolean) =>
    Math.max(0, ...rows
      .filter((r) => r.status === "SENT" && r.providerDeliveryStatus?.toLowerCase() !== "failed" && (!approvedOnly || r.metaTemplateName))
      .map((r) => r.sentAt?.getTime() ?? 0));
  const anyGood = lastGood(false);
  const approvedGood = lastGood(true);
  for (const failure of [...failures].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0))) {
    if (!failure.code || isOneMessageError(failure.code)) continue;
    const known = whatsAppAccountFault(failure.code);
    // A message Meta has not approved fails while the others go.
    const clearedAt = known?.kind === "wording" ? 0 : known?.kind === "payment" ? approvedGood : anyGood;
    if ((failure.at?.getTime() ?? 0) < clearedAt) continue;
    return {
      failure,
      fault: known ?? {
        headline: `Meta is rejecting WhatsApp messages (code ${failure.code})`,
        detail: "The last error is below. Open Meta Business settings and check the WhatsApp account before retrying from the outbox.",
      },
    };
  }
  return null;
}

async function recentRows(orgId: string): Promise<SendRow[]> {
  return prisma.outboundMessage
    .findMany({
      where: { orgId, channel: "WHATSAPP", createdAt: { gte: new Date(Date.now() - LOOKBACK_MS) } },
      select: {
        status: true, lastErrorCode: true, lastError: true, lastAttemptAt: true, sentAt: true, metaTemplateName: true,
        providerDeliveryStatus: true, providerDeliveryErrorCode: true, providerDeliveryError: true,
        to: true, client: { select: { fullName: true, phone: true } }, job: { select: { client: { select: { fullName: true, phone: true } } } }, invoice: { select: { client: { select: { fullName: true, phone: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    })
    .catch(() => []);
}

/**
 * The fault stopping this business's WhatsApp, in one line, or null. From the
 * outbox alone, with no call to Meta, so the dashboard and the morning email
 * can ask. A business that never connected WhatsApp has nothing to fix.
 */
export async function whatsAppTrouble(orgId: string): Promise<string | null> {
  const summary = await whatsappConfigSummaryForOrg(orgId).catch(() => ({ configured: false }));
  if (!summary.configured) return null;
  const rows = await recentRows(orgId);
  return currentFault(rows, failuresIn(rows))?.fault.headline ?? null;
}

export async function assessWhatsAppRenewal(orgId: string): Promise<WhatsAppRenewalAssessment> {
  const summary = await whatsappConfigSummaryForOrg(orgId).catch(() => ({ configured: false }));

  if (!summary.configured) {
    return {
      status: "attention",
      headline: "WhatsApp is not set up, so nothing is being sent",
      detail: "Add your Meta details below. Until then every WhatsApp message fails.",
      metaCodes: [],
      sampleError: null,
      notReached: [],
      latestFailureAt: null,
      failures: 0,
      offerConnect: false,
    };
  }

  const health = await whatsappHealthCheckForOrg(orgId).catch(() => null);

  const rows = await recentRows(orgId);
  const failed = failuresIn(rows);
  const current = currentFault(rows, failed);
  const offerConnect = current?.fault.kind === "number" || !rows.some((r) => r.status === "SENT" && r.providerDeliveryStatus?.toLowerCase() !== "failed");
  const latestFailureAt = failed[0]?.at ?? null;
  const sampleError = current?.failure.error ?? failed.find((f) => f.error)?.error ?? null;
  const metaCodes = [...new Set(failed.flatMap((f) => (f.code && !isOneMessageError(f.code) ? [f.code] : [])))];

  if (health && !health.ok) {
    return {
      status: "broken",
      headline: "WhatsApp connection check failed",
      detail: health.error ?? null,
      metaCodes,
      sampleError,
      notReached: [],
      latestFailureAt,
      failures: failed.length,
      offerConnect,
    };
  }

  if (current) {
    const { headline, detail } = current.fault;
    return { status: "broken", headline, detail, metaCodes, sampleError, notReached: [], latestFailureAt, failures: failed.length, offerConnect };
  }

  // A fault with the account that messages have gone out after is fixed, and
  // the ones it stopped are history. Only a message that failed on its own counts.
  const recently = Date.now() - ONE_MESSAGE_MS;
  const alone = failed.filter((f) => (!f.code || isOneMessageError(f.code)) && (f.at?.getTime() ?? 0) >= recently);
  if (alone.length > 0) {
    const explained = new Map<string, string>();
    for (const f of alone) {
      const why = oneMessageWords(f.code) ?? "WhatsApp did not deliver this message.";
      if (f.who && !explained.has(f.who)) explained.set(f.who, why);
    }
    return {
      status: "attention",
      headline: `${alone.length} WhatsApp message${alone.length === 1 ? "" : "s"} did not arrive`,
      detail: `${health?.ok && !offerConnect ? "WhatsApp itself is working. " : ""}The full list is in the outbox.`,
      metaCodes,
      // Only a failure with no plain words shows what Meta wrote.
      sampleError: alone.find((f) => f.error && !(f.who && oneMessageWords(f.code)))?.error ?? null,
      notReached: [...explained].slice(0, NAMED).map(([who, why]) => ({ who, why })),
      latestFailureAt: alone[0]?.at ?? null,
      failures: alone.length,
      offerConnect,
    };
  }

  return {
    status: "ok",
    headline: null,
    detail: null,
    metaCodes: [],
    sampleError: null,
    notReached: [],
    latestFailureAt: null,
    failures: 0,
    offerConnect,
  };
}
