/**
 * What Duukar writes on WhatsApp to the businesses that use it: the trial,
 * the subscription and the account. Never to a business's own clients. They
 * go from Eagle Info Solutions' number, so each opens with the name Duukar.
 *
 * Meta approves each word for word. Pure: no database.
 */
export type ShopMessage = {
  /** The name to give it in Meta. */
  name: string;
  /** What the platform console calls it. */
  label: string;
  /** When it goes, in words, for the console. */
  when: string;
  body: string;
  /** An example for each blank but the person and the business: Meta asks for one. */
  samples: Record<string, string>;
};

/** The footer to give each in Meta: the number can show one name only. */
export const SHOP_MESSAGE_FOOTER = "Duukar, from Eagle Info Solutions";

export const SHOP_MESSAGES = {
  ACCOUNT_READY: {
    name: "duukar_account_ready_v1",
    label: "Account ready",
    when: "After sign up",
    body: "Duukar: your account is ready.\n\nHello {person}, the workspace for {business} is open. Please sign in at duukar.com with the email address you gave us.\n\nIf anything is not clear, reply to this message and we will help you.",
    samples: {},
  },
  TRIAL_ENDING: {
    name: "duukar_trial_ending_v1",
    label: "Trial ending",
    when: "14, 7, 3 and 1 days before it ends",
    body: "Duukar: your free trial is close to its end.\n\nHello {person}, the free trial for {business} ends on {date}. After that day you can read your records, but you cannot add new ones until you choose a plan. The free plan is one of them.\n\nYou can choose in Settings, under Billing. Your records stay with you either way.",
    samples: { date: "15 Jan 2027" },
  },
  TRIAL_ENDED: {
    name: "duukar_trial_ended_v1",
    label: "Trial ended",
    when: "The morning after it ends",
    body: "Duukar: your free trial has ended.\n\nHello {person}, the free trial for {business} ended on {date}. Your records are safe and you can still read them, but you cannot add new ones for now.\n\nFull use comes back when you update your account in Settings, under Billing. Please reply to this message if you need help.",
    samples: { date: "15 Jan 2027" },
  },
  PAYMENT_DUE: {
    name: "duukar_payment_due_v1",
    label: "Payment due soon",
    when: "7 days and 1 day before the paid time ends",
    body: "Duukar: your subscription is due soon.\n\nHello {person}, the subscription for {business} is paid until {date}. We do not take money from you automatically, so please pay before that day to keep full use.\n\nYou can pay in Settings, under Billing. If you have already paid, thank you, and please ignore this message.",
    samples: { date: "15 Jan 2027" },
  },
  PAYMENT_RECEIVED: {
    name: "duukar_payment_received_v1",
    label: "Payment received",
    when: "When a payment is confirmed",
    body: "Duukar: we have received your payment.\n\nHello {person}, thank you. We received {amount} for {business}, and your subscription now runs until {date}.\n\nYou can see this payment in Settings, under Billing.",
    samples: { amount: "UGX 35,000", date: "15 Feb 2027" },
  },
  PAYMENT_FAILED: {
    name: "duukar_payment_failed_v1",
    label: "Payment failed",
    when: "When a payment does not go through",
    body: "Duukar: your payment did not go through.\n\nHello {person}, we did not receive the last payment you tried for {business}. Please try again in Settings, under Billing.\n\nIf the money left your account, reply to this message and we will check it with you.",
    samples: {},
  },
  PAYMENT_LATE: {
    name: "duukar_payment_overdue_v1",
    label: "Payment late",
    when: "The morning after the due date",
    body: "Duukar: your subscription payment is late.\n\nHello {person}, the subscription for {business} was due on {date}. You still have full use until {until}. After that day you can read your records, but you cannot add new ones until you pay or move to the free plan.\n\nYou can do both in Settings, under Billing. If you need more time, please reply and talk to us.",
    samples: { date: "15 Jan 2027", until: "22 Jan 2027" },
  },
  READ_ONLY: {
    name: "duukar_read_only_v1",
    label: "Reading only",
    when: "7 days after the due date, still unpaid",
    body: "Duukar: your workspace is now for reading only.\n\nHello {person}, we have not received the subscription payment for {business}. Your records are safe and you can still read them, but you cannot add new ones for now.\n\nFull use comes back when you pay or move to the free plan in Settings, under Billing. Reply here if something is wrong.",
    samples: {},
  },
  PAYMENT_RETURNED: {
    name: "duukar_payment_returned_v1",
    label: "Payment returned",
    when: "When the payment company takes one back",
    body: "Duukar: the payment company returned your payment.\n\nHello {person}, the payment of {amount} for {business} went back, so your subscription now ends on {date}.\n\nIf you did not ask for this, please reply to this message and we will look into it with you.",
    samples: { amount: "UGX 35,000", date: "15 Jan 2027" },
  },
  PLAN_CANCELLED: {
    name: "duukar_plan_cancelled_v1",
    label: "Subscription cancelled",
    when: "When the business cancels",
    body: "Duukar: we have cancelled your subscription, as you asked.\n\nHello {person}, {business} keeps full use until {date}. After that day you can still read your records.\n\nIf you did not ask for this, please reply to this message.",
    samples: { date: "15 Jan 2027" },
  },
  FREE_PLAN: {
    name: "duukar_free_plan_v1",
    label: "On the free plan",
    when: "When the business moves to it",
    body: "Duukar: you are now on the free plan.\n\nHello {person}, {business} has moved to the free plan. It has no end date and there is nothing to pay. Your records stay as they are.\n\nIf you did not ask for this, please reply to this message.",
    samples: {},
  },
  ACCOUNT_PAUSED: {
    name: "duukar_account_paused_v1",
    label: "Account paused",
    when: "When you deactivate a business",
    body: "Duukar: we have paused your account.\n\nHello {person}, we have paused the account for {business}. Your records are safe and you can still read them, but you cannot add new ones.\n\nPlease reply to this message, so that we can tell you why and help you open it again.",
    samples: {},
  },
  ACCOUNT_OPEN: {
    name: "duukar_account_open_again_v1",
    label: "Account open again",
    when: "When you reactivate a business",
    body: "Duukar: your account is open again.\n\nHello {person}, you can use {business} in full from now. Thank you for your patience.\n\nPlease reply to this message if anything does not work as before.",
    samples: {},
  },
  PLANNED_WORK: {
    name: "duukar_planned_work_v1",
    label: "Planned work",
    when: "When you send it, below",
    body: "Duukar: we have work planned on the system.\n\nHello {person}, {business} may not open for a short time on {day}, between {from} and {to}. Your records are safe, and you do not need to do anything.\n\nPlease reply to this message if you still cannot sign in after that.",
    samples: { day: "Sunday 17 January", from: "10 PM", to: "11 PM" },
  },
} as const satisfies Record<string, ShopMessage>;

export type ShopMessageKey = keyof typeof SHOP_MESSAGES;
export const SHOP_MESSAGE_KEYS = Object.keys(SHOP_MESSAGES) as ShopMessageKey[];

export function isShopMessageKey(value: string): value is ShopMessageKey {
  return Object.hasOwn(SHOP_MESSAGES, value);
}

/** The blanks in the order they stand: Meta's {{1}}, {{2}} and so on. */
export function shopMessageBlanks(message: ShopMessage): string[] {
  return [...message.body.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]);
}

/** The wording to paste into Meta. */
export function shopMessageForMeta(message: ShopMessage): string {
  const blanks = shopMessageBlanks(message);
  return message.body.replace(/\{([a-z]+)\}/g, (_, name: string) => `{{${blanks.indexOf(name) + 1}}}`);
}

/**
 * The message as one person gets it, and the values in Meta's order. Null when
 * a blank has no value: Meta refuses an empty one, and a half sentence about
 * money is worse than none. A value is put on one line, which Meta requires.
 */
export function fillShopMessage(message: ShopMessage, values: Record<string, string | null | undefined>): { body: string; values: string[] } | null {
  const clean = shopMessageBlanks(message).map((name) => (values[name] ?? "").replace(/\s+/g, " ").trim());
  if (clean.some((v) => v === "")) return null;
  let i = 0;
  return { body: message.body.replace(/\{[a-z]+\}/g, () => clean[i++]), values: clean };
}
