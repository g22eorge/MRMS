/**
 * Each trade's workspace: what its dashboard counts, the buttons beside New
 * job, the services and kits it starts its price list with, the checklists at
 * its stages, and which of the shared tools it uses (deposits, client
 * approval, repeat orders, service reminders).
 *
 * Every tool meets a part Duukar already has: price list lines and kits fill
 * quotations, deposits are payments on the job, approvals move the job's
 * stage, kept details fill the next intake. Repair has no workspace here and
 * keeps its own screens exactly.
 *
 * Pure and client safe.
 */
import { DEFAULT_TRADE_KEY } from "./templates";

export type TodayCard =
  /** Open jobs on these stages. */
  | { kind: "stages"; title: string; stages: readonly string[] }
  /** Open jobs whose intake date (Needed by, Occasion date) falls in the next days. */
  | { kind: "dateWithin"; title: string; field: string; days: number }
  /** Open jobs whose yes or no answer is Yes, still before a stage (permits). */
  | { kind: "answerYes"; title: string; field: string; beforeStage: string }
  /** Finished work whose next service falls due within the next days. */
  | { kind: "serviceDue"; title: string; days: number }
  /** Open jobs at their first stage with no deposit taken. */
  | { kind: "noDeposit"; title: string }
  /** Open jobs with an appointment booked within the next days (fittings). */
  | { kind: "appointments"; title: string; days: number }
  | ShopCard;

/** Cards of a trade that sells goods; they count sales, stock and debts, not jobs (lib/trades/shop-today). */
export type ShopCard = { kind: "salesToday" | "lowStock" | "outOfStock" | "owing" | "overLimit" | "toReceive"; title: string };

export type QuickAction = { label: string; href: string };

export type TradeWorkspace = {
  today: readonly TodayCard[];
  quickActions: readonly QuickAction[];
  /** Services the price list starts with; the business fills in the prices. */
  priceList: readonly { name: string; unit?: string }[];
  /** Kits the price list starts with; the business picks their stock items. */
  kits: readonly string[];
  /** Ticks to complete at a stage, by stage code. */
  checklists: Readonly<Record<string, readonly string[]>>;
  /** Remind staff to take a deposit when a job is booked in. */
  deposit: boolean;
  /** Stages at which the client may approve from their status link. */
  clientApproves: readonly string[];
  /** Offer to start a new job from an earlier one. */
  repeatOrder: boolean;
  /** Months after handover that the next service falls due, if any. */
  serviceMonths: number | null;
  /** Lines in the trade's own voice for the client's messages. */
  messages: { booked: string; ready: string };
  /** What the details kept on the client are called (Measurements). */
  keptTitle?: string;
  /** What the work is called on an invoice line and quotation ("Tailoring, Suit"). */
  lineWord: string;
  /**
   * A visit planned from the job page, linked to the job, with the address
   * taken from the job's own intake answer.
   */
  siteVisit?: { label: string; type: "ONSITE_REPAIR" | "ASSESSMENT" | "DELIVERY"; addressField?: string };
  /** An appointment booked on the job and sent to the client (a fitting). */
  appointment?: { label: string };
  /** Costs paid for the client go on the invoice at cost, with no VAT (duty, taxes). */
  passThrough?: boolean;
  /**
   * An insurer may approve the stage that waits for approval (a garage's
   * insurance job): staff record the insurer's answer on the job, and the
   * job carries a printable claim pack for the insurer.
   */
  insurerApproval?: boolean;
};

// Quotations live under Documents (Invoicing) as well as Sales, so a business
// without Sales still reaches them.
const NEW_QUOTE: QuickAction = { label: "New quotation", href: "/documents/quotations?new=1" };
const STOCK: QuickAction = { label: "Check stock", href: "/inventory" };
const TILL: QuickAction = { label: "Open the till", href: "/pos" };
const RECEIVE: QuickAction = { label: "Receive stock", href: "/inventory/purchase-orders" };
const NEW_INVOICE: QuickAction = { label: "New invoice", href: "/documents/invoices?new=1" };
const FIELD: QuickAction = { label: "Plan a site visit", href: "/field/new" };

const WORKSPACES: Record<string, TradeWorkspace> = {
  appliance: {
    lineWord: "Repair",
    today: [
      { kind: "stages", title: "Waiting for parts", stages: ["waiting_parts"] },
      { kind: "stages", title: "Ready for collection", stages: ["ready"] },
    ],
    quickActions: [NEW_QUOTE, STOCK],
    priceList: [
      { name: "Diagnosis fee" },
      { name: "TV screen replacement" },
      { name: "Fridge gas refill" },
      { name: "Cooker repair" },
      { name: "Home visit", unit: "visit" },
    ],
    kits: [],
    checklists: { ready: ["Tested for an hour", "Accessories returned", "Client shown the fault fixed"] },
    deposit: false,
    clientApproves: [],
    repeatOrder: false,
    serviceMonths: null,
    messages: {
      booked: "We have your {item} and our technician will check it.",
      ready: "Your {item} is fixed, tested and ready for collection.",
    },
  },
  equipment: {
    siteVisit: { label: "Plan a site visit", type: "ONSITE_REPAIR", addressField: "site" },
    lineWord: "Service",
    today: [
      { kind: "serviceDue", title: "Services due this month", days: 30 },
      { kind: "stages", title: "Being serviced", stages: ["repair"] },
    ],
    quickActions: [FIELD, NEW_QUOTE],
    priceList: [
      { name: "Routine service", unit: "visit" },
      { name: "Oil and filter change" },
      { name: "Call out fee", unit: "visit" },
      { name: "Calibration" },
    ],
    kits: ["Service kit"],
    checklists: { repair: ["Oil and filters changed", "Load tested", "Safety checks done", "Next service date agreed"] },
    deposit: false,
    clientApproves: ["approval"],
    repeatOrder: true,
    serviceMonths: 3,
    messages: {
      booked: "We have booked in your {item} for service.",
      ready: "Your {item} has been serviced and is ready.",
    },
  },
  garage: {
    lineWord: "Vehicle work",
    today: [
      { kind: "stages", title: "Cars in the workshop", stages: ["assessment", "waiting_parts", "panel", "paint", "quality"] },
      { kind: "stages", title: "Waiting for the insurer or owner", stages: ["approval"] },
    ],
    quickActions: [NEW_QUOTE, STOCK],
    priceList: [
      { name: "Full service" },
      { name: "Brake pads, front" },
      { name: "Panel work", unit: "panel" },
      { name: "Spray paint", unit: "panel" },
      { name: "Wheel alignment" },
    ],
    kits: ["Minor service kit", "Major service kit"],
    checklists: { quality: ["Road tested", "Fluids topped up", "Car washed", "Items left in the car returned"] },
    deposit: false,
    clientApproves: ["approval"],
    insurerApproval: true,
    repeatOrder: true,
    serviceMonths: 6,
    messages: {
      booked: "We have your {item} in the workshop.",
      ready: "Your {item} is ready for collection.",
    },
    keptTitle: "Vehicle",
  },
  printing: {
    lineWord: "Printing",
    today: [
      { kind: "dateWithin", title: "Due today and tomorrow", field: "neededBy", days: 1 },
      { kind: "stages", title: "Proofs waiting for the client", stages: ["proof"] },
      { kind: "noDeposit", title: "Orders with no deposit" },
    ],
    quickActions: [NEW_QUOTE, STOCK],
    priceList: [
      { name: "Business cards", unit: "100" },
      { name: "Flyers A5", unit: "100" },
      { name: "Banner", unit: "square metre" },
      { name: "T shirt printing", unit: "piece" },
      { name: "Design fee" },
    ],
    kits: [],
    checklists: { proof: ["Spelling checked", "Colours checked", "Size checked"] },
    deposit: true,
    clientApproves: ["proof"],
    repeatOrder: true,
    serviceMonths: null,
    messages: {
      booked: "We have your {item} and will send you a proof to approve.",
      ready: "Your {item} is printed and ready for collection.",
    },
  },
  tailoring: {
    appointment: { label: "fitting" },
    lineWord: "Tailoring",
    today: [
      { kind: "appointments", title: "Fittings this week", days: 7 },
      { kind: "dateWithin", title: "Due before an occasion", field: "occasionDate", days: 7 },
      { kind: "noDeposit", title: "Orders with no deposit" },
    ],
    quickActions: [NEW_QUOTE, { label: "Clients", href: "/clients" }],
    priceList: [
      { name: "Suit, made to measure" },
      { name: "Dress, made to measure" },
      { name: "Trousers" },
      { name: "Shirt" },
      { name: "Alterations", unit: "piece" },
    ],
    kits: [],
    checklists: { fitting: ["Fit checked", "Length checked", "Client happy with the fit"] },
    deposit: true,
    clientApproves: [],
    repeatOrder: true,
    serviceMonths: null,
    messages: {
      booked: "We have taken your measurements for your {item}.",
      ready: "Your {item} is ready for collection.",
    },
    keptTitle: "Measurements",
  },
  installer: {
    siteVisit: { label: "Plan a site visit", type: "ONSITE_REPAIR", addressField: "siteAddress" },
    lineWord: "Installation",
    today: [
      { kind: "stages", title: "Surveys to do", stages: ["survey"] },
      { kind: "stages", title: "Installations under way", stages: ["installation", "testing"] },
      { kind: "serviceDue", title: "Maintenance visits due", days: 30 },
    ],
    quickActions: [FIELD, NEW_QUOTE],
    priceList: [
      { name: "Site survey", unit: "visit" },
      { name: "Installation labour", unit: "point" },
      { name: "Maintenance visit", unit: "visit" },
      { name: "Cabling", unit: "metre" },
    ],
    kits: ["Solar kit", "CCTV kit", "Network kit"],
    checklists: {
      survey: ["Roof or wall checked", "Cable runs measured", "Power needs noted", "Photos of the site taken"],
      testing: ["System tested", "Client shown how to use it", "Warranty explained"],
    },
    deposit: true,
    clientApproves: ["approval"],
    repeatOrder: true,
    serviceMonths: 6,
    messages: {
      booked: "We have your request and will arrange the site survey.",
      ready: "Your {item} is complete and handed over.",
    },
  },
  furniture: {
    siteVisit: { label: "Plan the delivery", type: "DELIVERY", addressField: "deliveryAddress" },
    lineWord: "Furniture work",
    today: [
      { kind: "dateWithin", title: "Deliveries this week", field: "deliveryDate", days: 7 },
      { kind: "stages", title: "Designs waiting for the client", stages: ["design"] },
      { kind: "noDeposit", title: "Orders with no deposit" },
    ],
    quickActions: [NEW_QUOTE, STOCK],
    priceList: [
      { name: "Sofa set" },
      { name: "Chair reupholstery", unit: "chair" },
      { name: "Bed frame" },
      { name: "Delivery", unit: "trip" },
    ],
    kits: [],
    checklists: { finishing: ["Finish checked", "Measurements checked", "Wrapped for delivery"] },
    deposit: true,
    clientApproves: ["design"],
    repeatOrder: true,
    serviceMonths: null,
    messages: {
      booked: "We have your order for your {item}.",
      ready: "Your {item} is ready for delivery.",
    },
  },
  signs: {
    siteVisit: { label: "Plan the install visit", type: "ONSITE_REPAIR", addressField: "siteAddress" },
    lineWord: "Signage",
    today: [
      { kind: "dateWithin", title: "Installs this week", field: "installDate", days: 7 },
      { kind: "answerYes", title: "Permits still needed", field: "permitNeeded", beforeStage: "installation" },
      { kind: "stages", title: "Designs waiting for the client", stages: ["approval"] },
    ],
    quickActions: [NEW_QUOTE, FIELD],
    priceList: [
      { name: "Sign", unit: "square metre" },
      { name: "Lit sign", unit: "square metre" },
      { name: "Installation" },
      { name: "Design fee" },
    ],
    kits: [],
    checklists: { fabrication: ["Permit in hand, if needed", "Size checked against the site"], installation: ["Fixed safely", "Lights tested, if lit", "Site left clean"] },
    deposit: true,
    clientApproves: ["approval"],
    repeatOrder: true,
    serviceMonths: null,
    messages: {
      booked: "We have your brief for your {item}.",
      ready: "Your {item} is installed and handed over.",
    },
  },
  clearing: {
    passThrough: true,
    lineWord: "Clearing services",
    today: [
      { kind: "stages", title: "Waiting on customs", stages: ["declared"] },
      { kind: "stages", title: "Released, to deliver", stages: ["released"] },
    ],
    quickActions: [NEW_QUOTE, { label: "Clients", href: "/clients" }],
    priceList: [
      { name: "Clearing fee" },
      { name: "Agency fee" },
      { name: "Transport", unit: "trip" },
      { name: "Storage", unit: "day" },
    ],
    kits: [],
    checklists: { documents: ["Commercial invoice", "Packing list", "Bill of lading or airway bill", "Client's tax number"] },
    deposit: false,
    clientApproves: [],
    repeatOrder: false,
    serviceMonths: null,
    messages: {
      booked: "We have your documents for your {item}.",
      ready: "Your {item} has been released.",
    },
  },
  retail: {
    lineWord: "Order",
    today: [
      { kind: "salesToday", title: "Sales today" },
      { kind: "lowStock", title: "Running low" },
      { kind: "outOfStock", title: "Out of stock" },
    ],
    quickActions: [TILL, STOCK, RECEIVE],
    priceList: [],
    kits: [],
    checklists: {},
    deposit: false,
    clientApproves: [],
    repeatOrder: true,
    serviceMonths: null,
    messages: {
      booked: "We have your {item}.",
      ready: "Your {item} is ready.",
    },
  },
  wholesale: {
    lineWord: "Order",
    today: [
      { kind: "owing", title: "Clients who owe" },
      { kind: "overLimit", title: "Over their credit limit" },
      { kind: "lowStock", title: "Running low" },
      { kind: "toReceive", title: "Deliveries to receive" },
    ],
    quickActions: [NEW_INVOICE, TILL, NEW_QUOTE, STOCK],
    priceList: [],
    kits: [],
    checklists: {},
    deposit: false,
    clientApproves: [],
    repeatOrder: true,
    serviceMonths: null,
    messages: {
      booked: "We have your {item}.",
      ready: "Your {item} is ready.",
    },
  },
  custom: {
    lineWord: "Work",
    today: [{ kind: "stages", title: "In progress", stages: ["working"] }],
    quickActions: [NEW_QUOTE],
    priceList: [],
    kits: [],
    checklists: {},
    deposit: false,
    clientApproves: [],
    repeatOrder: true,
    serviceMonths: null,
    messages: {
      booked: "We have your {item}.",
      ready: "Your {item} is ready.",
    },
  },
};

/** The trade's workspace, or null for repair, which keeps its own screens. */
export function tradeWorkspace(tradeKey?: string | null): TradeWorkspace | null {
  if (!tradeKey || tradeKey === DEFAULT_TRADE_KEY) return null;
  return WORKSPACES[tradeKey] ?? WORKSPACES.custom;
}

/** A message line with the item filled in. */
export function workspaceLine(line: string, item: string): string {
  return line.replaceAll("{item}", item);
}

/** The price list rows a business starts with: services, then kits, prices blank. */
export function starterPriceItems(tradeKey?: string | null): { name: string; unit: string | null; kind: "SERVICE" | "KIT"; position: number }[] {
  const ws = tradeWorkspace(tradeKey);
  if (!ws) return [];
  return [
    ...ws.priceList.map((s) => ({ name: s.name, unit: s.unit ?? null, kind: "SERVICE" as const })),
    ...ws.kits.map((name) => ({ name, unit: null, kind: "KIT" as const })),
  ].map((row, position) => ({ ...row, position }));
}
