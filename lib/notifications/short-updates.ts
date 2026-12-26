/**
 * The short set of client messages (owner, 2026-12-26): a client is told only
 * what they need, not every stage of the repair. A repair wrote about five
 * messages before, and up to fourteen.
 *
 * - received: we have the device, with its job number
 * - approval: the price, when the client has to say yes
 * - ready: come and collect, with what is left to pay
 * - delay: one notice, once per job, when it waits for a part
 *
 * Two more can be switched on: a thank you for each payment, and one reminder
 * to collect. Every other stage is silent.
 *
 * It is a business's choice (Organization.clientUpdateKinds). Empty means
 * every stage is told, which is how every business started.
 */
import type { JobStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { DEFAULT_TRADE_KEY } from "@/lib/trades/templates";

export const SHORT_UPDATE_KINDS = [
  { key: "received", label: "Received", note: "We have the device, with its job number.", on: true },
  { key: "approval", label: "Price to approve", note: "The price, when the client has to say yes.", on: true },
  { key: "ready", label: "Ready to collect", note: "Come and collect, with what is left to pay.", on: true },
  { key: "delay", label: "Delayed", note: "Once per job, when it waits for a part.", on: true },
  { key: "payment", label: "Payment received", note: "A thank you for each payment.", on: false },
  { key: "pickupReminder", label: "Reminder to collect", note: "One reminder, if the device is still here.", on: false },
] as const;

/** When the one reminder to collect goes, where the business set no hours. */
export const SHORT_PICKUP_REMINDER_HOURS = 72;

export type ShortUpdateKind = (typeof SHORT_UPDATE_KINDS)[number]["key"];
export type ShortUpdates = Record<ShortUpdateKind, boolean>;
/** The kinds a change of status can send. */
export type StatusUpdateKind = Extract<ShortUpdateKind, "approval" | "ready" | "delay">;

export const DEFAULT_SHORT_UPDATES = Object.fromEntries(SHORT_UPDATE_KINDS.map((k) => [k.key, k.on])) as ShortUpdates;

/** Each kind's own switch as stored, whether or not the short set is on. */
export function storedKinds(raw: unknown): ShortUpdates {
  const stored = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(SHORT_UPDATE_KINDS.map((k) => [k.key, typeof stored[k.key] === "boolean" ? stored[k.key] : k.on])) as ShortUpdates;
}

/**
 * The business's choice, or null when it tells clients every stage. Turned
 * off it keeps its ticks ({ only: false }), so turning it on again finds them.
 */
export function readShortUpdates(raw: unknown): ShortUpdates | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return (raw as { only?: unknown }).only === false ? null : storedKinds(raw);
}

/** Repair only: a business with a trade's stages names its own (a fitting, a proof). */
export function offersShortUpdates(tradeKey: string | null | undefined): boolean {
  return !tradeKey || tradeKey === DEFAULT_TRADE_KEY;
}

export async function shortUpdatesFor(orgId: string): Promise<ShortUpdates | null> {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { clientUpdateKinds: true, tradeKey: true } });
  return offersShortUpdates(org?.tradeKey) ? readShortUpdates(org?.clientUpdateKinds) : null;
}

/**
 * What a move tells the client, or null for a silent one. A job completed
 * straight from the bench never passed Ready, so its client is told then.
 */
export function statusUpdateKind(from: JobStatus, to: JobStatus): StatusUpdateKind | null {
  if (to === "AWAITING_APPROVAL") return "approval";
  if (to === "READY_FOR_PICKUP") return "ready";
  if (to === "COMPLETED" && from !== "READY_FOR_PICKUP" && from !== "DELIVERED") return "ready";
  if (to === "WAITING_FOR_PARTS") return "delay";
  return null;
}

/**
 * The words that stand where the stage stood. The message Meta approved reads
 * "Status: ...", so no new wording has to be approved for them.
 */
export function statusUpdateWords(kind: StatusUpdateKind, stageWords: string, money: { amount: string | null; priced: boolean }): string {
  const { amount } = money;
  if (kind === "approval") return amount ? `${stageWords}. Price: ${amount}. Reply YES to go ahead` : `${stageWords}. Reply YES to go ahead`;
  // A job with no price yet says nothing about money, rather than "nothing to pay".
  if (kind === "ready") return amount ? `${stageWords}. To pay: ${amount}` : money.priced ? `${stageWords}. Nothing left to pay` : stageWords;
  return `${stageWords}. We will message you when it is ready`;
}
