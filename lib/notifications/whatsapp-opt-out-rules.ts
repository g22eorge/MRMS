/**
 * Which WhatsApp messages still go to a number that asked us to stop. Pure:
 * no database. The list itself is lib/notifications/whatsapp-opt-out.ts.
 */

/** Kept on the outbox row of a message that was held back. */
export const ASKED_TO_STOP = "This client replied STOP on WhatsApp. Call them instead.";

/** The one message that answers a STOP or a START. */
export const STOP_ANSWER_KEY = "STOP_ANSWER";

/**
 * STOP holds back what the system sends by itself. A person's own reply, a
 * document staff chose to send and the answer to the STOP still go.
 */
export function heldByStop(row: { type: string; templateKey: string | null }, documentKey: string): boolean {
  if (row.type === "STAFF_REPLY" || row.type === "ADMIN_TEST") return false;
  return row.templateKey !== documentKey && row.templateKey !== STOP_ANSWER_KEY;
}

/** Offers and after-sales follow-ups: a STOP that answers one is about those. */
const OFFER_TYPES = new Set(["CAMPAIGN_MESSAGE", "CLIENT_FOLLOW_UP"]);

/**
 * What a STOP is about. After an offer, which says "Reply STOP to stop these
 * offers", it is the offers. After anything else, after STOP ALL, or from
 * someone whose offers are already off, it is every automatic message.
 */
export function stopMeansEverything(input: { word: "STOP" | "STOP ALL"; lastMessageType: string | null; offersAlreadyOff: boolean }): boolean {
  if (input.word === "STOP ALL" || input.offersAlreadyOff) return true;
  return !(input.lastMessageType && OFFER_TYPES.has(input.lastMessageType));
}
