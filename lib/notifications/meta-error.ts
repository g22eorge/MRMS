/**
 * The numeric Meta error code inside a provider error message, such as
 * `... {"error":{"message":"(#133010) Account not registered","code":133010}}`.
 * Some send paths keep only the text, so the code is read back from it.
 */
export function metaErrorCodeFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = text.match(/"code"\s*:\s*(\d+)/) ?? text.match(/\(#(\d+)\)/);
  return match ? match[1] : null;
}

/** The outbox's lastErrorCode for a failed WhatsApp send. */
export function whatsappErrorCode(errorCode: string | null | undefined, error: string | null | undefined): string {
  const code = errorCode || metaErrorCodeFromText(error);
  return code ? `API_ERROR_${code}` : "SEND_ERROR";
}

/**
 * What a Meta error says about the business's own WhatsApp account, checked
 * against Meta's error code page on 2026-12-26. A code with no entry in
 * either list below is reported by its number.
 */
export type WhatsAppAccountFault = { kind: "number" | "payment" | "token" | "restricted" | "name" | "wording"; headline: string; detail: string };

const FAULTS: Array<{ codes: string[]; fault: WhatsAppAccountFault }> = [
  {
    codes: ["133010", "131045"],
    fault: {
      kind: "number",
      headline: "The WhatsApp number is not connected, so nothing is being sent",
      detail: "Meta says that this number is not registered for sending. A number used in the WhatsApp Business app on a phone usually cannot also send from here. Connect the number below, or save another one.",
    },
  },
  {
    codes: ["131042"],
    fault: {
      kind: "payment",
      headline: "WhatsApp messages are stopped: Meta could not charge your card",
      detail: "Add or renew the payment card in Meta Business settings, under WhatsApp accounts, Payment settings. Then retry the failed messages from the outbox.",
    },
  },
  {
    codes: ["0", "190"],
    fault: {
      kind: "token",
      headline: "The WhatsApp access token has expired or was removed",
      detail: "Make a new access token in Meta Business settings and save it in the form below.",
    },
  },
  {
    codes: ["131031", "131048", "368"],
    fault: {
      kind: "restricted",
      headline: "Meta has restricted the WhatsApp account",
      detail: "Open WhatsApp Manager and read the alert there. Messages stay stopped until Meta lifts the restriction.",
    },
  },
  {
    codes: ["131037"],
    fault: {
      kind: "name",
      headline: "Meta has not approved the name clients see on WhatsApp",
      detail: "Open WhatsApp Manager, Phone numbers, and finish or change the display name.",
    },
  },
  {
    codes: ["132001", "132007", "132015", "132016"],
    fault: {
      kind: "wording",
      headline: "Meta has not approved, or has paused, one of the messages",
      detail: "Check the message in WhatsApp Manager, Message templates. Its name and language there must match Settings, Notifications, Templates.",
    },
  },
];

export function whatsAppAccountFault(code: string): WhatsAppAccountFault | null {
  return FAULTS.find((f) => f.codes.includes(code))?.fault ?? null;
}

/**
 * About one message or one client, not the account: 131047 is a client who
 * has not written in the last 24 hours, 131026 a client not on WhatsApp.
 */
const ONE_MESSAGE_ONLY = new Set([
  "130429", "130472", "131008", "131009", "131021", "131026", "131030", "131047", "131049", "131050",
  "131051", "131052", "131053", "131056", "132000", "132005", "132012",
]);

export function isOneMessageError(code: string): boolean {
  return ONE_MESSAGE_ONLY.has(code);
}

/** Why one message did not arrive and what to do about it, in plain words. Null for a code with nothing useful to add. */
const ONE_MESSAGE_WORDS: Record<string, string> = {
  "131026": "WhatsApp cannot reach this number. It may not be on WhatsApp. Call the client, or save another number.",
  "131047": "The client has not written in the last 24 hours, so only an approved message can go.",
  "131049": "WhatsApp held this message back so that the client does not get too many. Try again tomorrow.",
  "131050": "The client asked WhatsApp for no more offers from you.",
  "131021": "This is your own WhatsApp number, so it cannot get the message.",
};

export function oneMessageWords(code: string | null | undefined): string | null {
  return code ? ONE_MESSAGE_WORDS[code] ?? null : null;
}
