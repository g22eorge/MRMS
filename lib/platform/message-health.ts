import type { OutboundMessageChannel } from "@prisma/client";

import { withoutAddresses } from "@/lib/error-events";
import { ASKED_TO_STOP } from "@/lib/notifications/whatsapp-opt-out-rules";
import { EIS_ORG_ID } from "@/lib/org";
import { prisma } from "@/lib/prisma";

/**
 * Whether each business's email, WhatsApp and SMS are going out, for the
 * platform console. Counts and reasons only: never who a message was to or
 * what it said.
 */
export const CHANNEL_LABEL: Record<OutboundMessageChannel, string> = { EMAIL: "Email", WHATSAPP: "WhatsApp", SMS: "SMS" };

export type MessageState = "SENDING" | "SOME_FAILED" | "NOT_SENDING" | "NOT_SET_UP";

export type MessageHealth = {
  orgId: string;
  orgName: string;
  channel: OutboundMessageChannel;
  state: MessageState;
  /** In the last seven days. */
  sent: number;
  failed: number;
  lastSentAt: Date | null;
  /** The first failure since anything last went out: when this trouble began. */
  failingSince: Date | null;
  reason: string | null;
  /** Duukar's operator has to act: not a customer who never connected WhatsApp or SMS. */
  needsOperator: boolean;
};

/** A fault of the account itself, so one failure is proof enough. */
const ACCOUNT_FAULT = /133010|account not registered|131042|api key is invalid|domain is not verified|not configured|not set up/i;
/** Anything else may be one wrong address or number, so it takes several messages in a row. */
const IN_A_ROW = 3;

/** What to do about a provider's refusal, in plain words; the provider's own words when it is not one we know. */
export function failureReason(error: string | null): string {
  const text = error ?? "";
  if (/133010|account not registered/i.test(text)) return "The WhatsApp number is not registered with Meta.";
  if (/131042/.test(text)) return "Meta could not charge the WhatsApp card.";
  if (/api key is invalid/i.test(text)) return "The Resend key is wrong or was removed.";
  if (/domain is not verified/i.test(text)) return "The sending address is not verified with Resend.";
  if (/not configured|not set up/i.test(text)) return "Not set up.";
  if (/quota exceeded/i.test(text)) return "The month's SMS allowance is used up.";
  return withoutAddresses(text).slice(0, 200) || "No reason was recorded.";
}

type Row = {
  orgId: string; orgName: string; channel: OutboundMessageChannel;
  sent: number; failed: number; lastSentAt: Date | null;
  /** Failed messages written after the newest one that went out. */
  failedSince: number; failingSince: Date | null; lastError: string | null;
};

export function judge(row: Row): MessageHealth {
  const { lastError, failedSince, ...rest } = row;
  const reason = row.failed > 0 ? failureReason(lastError) : null;
  const broken = failedSince >= IN_A_ROW || (failedSince > 0 && ACCOUNT_FAULT.test(lastError ?? ""));
  const state: MessageState = row.failed === 0 ? "SENDING"
    : !broken ? "SOME_FAILED"
    : reason === "Not set up." ? "NOT_SET_UP" : "NOT_SENDING";
  // Email is one account for every business, and Eagle Info is the operator's
  // own shop. Any other business connects its own WhatsApp and buys its SMS.
  const theirs = state === "NOT_SET_UP" || /quota exceeded/i.test(lastError ?? "");
  const needsOperator = broken && (!theirs || row.channel === "EMAIL" || row.orgId === EIS_ORG_ID);
  return { ...rest, reason, state, needsOperator };
}

const ORDER: MessageState[] = ["NOT_SENDING", "NOT_SET_UP", "SOME_FAILED", "SENDING"];

/**
 * Every live business and channel with a message written in the last seven
 * days, worst first. Messages are put in the order they were written: a retry
 * renews `lastAttemptAt`, which would make one bad address look newest.
 */
export async function loadMessageHealth(now = new Date()): Promise<MessageHealth[]> {
  const since = new Date(now.getTime() - 7 * 86_400_000);
  const rows = await prisma.$queryRaw<Row[]>`
    WITH m AS (
      SELECT "orgId", "channel"::text AS channel, "createdAt" AS at,
        -- WhatsApp can accept a message and report later that it was not delivered.
        ("status"::text <> 'SENT' OR lower(coalesce("providerDeliveryStatus", '')) = 'failed') AS bad,
        coalesce("lastError", "providerDeliveryError") AS err
      FROM "OutboundMessage"
      WHERE "createdAt" >= ${since}
        -- DEAD is also how a message is withdrawn (replaced, discarded, its job
        -- deleted). One that was never tried, or was withdrawn, did not fail.
        AND ("status"::text = 'SENT' OR ("status"::text IN ('FAILED', 'DEAD')
          AND ("attemptCount" > 0 OR "lastAttemptAt" IS NOT NULL)
          AND coalesce("lastError", '') NOT IN ('Job deleted', 'Request deleted', 'Job moved to another client', 'Replaced by a later status change', ${ASKED_TO_STOP})))
    ), n AS (
      SELECT m.*, max(at) FILTER (WHERE NOT bad) OVER (PARTITION BY "orgId", channel) AS last_ok FROM m
    )
    SELECT n."orgId", o."name" AS "orgName", n.channel,
      (count(*) FILTER (WHERE NOT bad))::int AS sent,
      (count(*) FILTER (WHERE bad))::int AS failed,
      max(last_ok) AS "lastSentAt",
      (count(*) FILTER (WHERE bad AND (last_ok IS NULL OR at > last_ok)))::int AS "failedSince",
      min(at) FILTER (WHERE bad AND (last_ok IS NULL OR at > last_ok)) AS "failingSince",
      (array_agg(err ORDER BY at DESC) FILTER (WHERE bad))[1] AS "lastError"
    FROM n JOIN "Organization" o ON o."id" = n."orgId"
    WHERE o."isActive"
    GROUP BY n."orgId", o."name", n.channel
  `;
  return rows.map(judge).sort((a, b) =>
    Number(b.needsOperator) - Number(a.needsOperator)
    || ORDER.indexOf(a.state) - ORDER.indexOf(b.state)
    || a.orgName.localeCompare(b.orgName));
}

export type MessageTrouble = {
  /** "Email, WhatsApp"; empty when every channel the operator answers for is fine. */
  channels: string;
  /** Which businesses, and since what was last sent: a new outage reads differently from a closed one. */
  which: string;
};

export function messageTrouble(health: MessageHealth[]): MessageTrouble {
  const bad = health.filter((h) => h.needsOperator);
  return {
    channels: [...new Set(bad.map((h) => CHANNEL_LABEL[h.channel]))].join(", "),
    which: bad.map((h) => `${h.orgId}:${h.channel}:${h.lastSentAt?.getTime() ?? "none"}`).sort().join(","),
  };
}
