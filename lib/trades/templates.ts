/**
 * Trade templates: the job path each kind of business walks (plan: "Duukar
 * trade templates", 2026-12-20).
 *
 * Every business picks a trade. The trade names the stages a job walks through,
 * the words on screen, and the questions asked at intake. Each stage sits on a
 * phase, and a phase is one of the job statuses the system already acts on:
 * completing a job still issues its invoice, the approval phase still records
 * the client's yes or no, and Ready still starts the collection reminders. The
 * stage only decides what people read.
 *
 * Repair is the default and keeps today's statuses as its stages, so a repair
 * business sees exactly what it saw before trades existed.
 *
 * Pure data: safe for client components, no database access here.
 */
import type { JobStatus } from "@/lib/job-status";

/**
 * The statuses a stage may sit on. Outside-technician statuses belong to the
 * repair path alone, and Cancelled (CLOSED) is never a stage: every job can be
 * closed without finishing, whatever its trade.
 */
export const STAGE_PHASES = [
  "RECEIVED",
  "DIAGNOSING",
  "AWAITING_APPROVAL",
  "IN_REPAIR",
  "WAITING_FOR_PARTS",
  "REFERRED",
  "READY_FOR_PICKUP",
  "COMPLETED",
] as const satisfies readonly JobStatus[];
export type StagePhase = (typeof STAGE_PHASES)[number];

/** A phase as an owner reads it when choosing one for a stage. */
export const PHASE_LABEL: Record<StagePhase, string> = {
  RECEIVED: "Booked in",
  DIAGNOSING: "Checking",
  AWAITING_APPROVAL: "Waiting for client OK",
  IN_REPAIR: "Working",
  WAITING_FOR_PARTS: "Waiting for materials",
  REFERRED: "With an outside partner",
  READY_FOR_PICKUP: "Ready",
  COMPLETED: "Handed over",
};

export type TradeStage = {
  /** Stable code saved on the job (Job.stageKey). Lower case, no spaces. */
  key: string;
  /** What staff read. */
  label: string;
  /** What the client reads in messages, the portal and the status page. */
  clientLabel: string;
  phase: StagePhase;
  /**
   * Ticks to complete at this stage, set by the business in Settings > Job
   * stages. Absent: the trade's own checklist for the stage, if any
   * (lib/trades/workspace).
   */
  checklist?: readonly string[];
  /**
   * Whether the client approves this stage from their status link, set by the
   * business. Absent: as the trade's workspace says (lib/trades/workspace).
   */
  clientApproves?: boolean;
};

export type IntakeField = {
  key: string;
  label: string;
  type: "text" | "number" | "date" | "select" | "yesno";
  options?: readonly string[];
  required?: boolean;
  /** Saved on the client as well, so a repeat order starts filled in. */
  keepOnClient?: boolean;
};

export type TradeWords = {
  /** The thing a job is about: device, vehicle, garment, order. */
  item: string;
  items: string;
  /** The person who does the work: technician, mechanic, tailor. */
  worker: string;
  workers: string;
  /** The name of the jobs module in the menu and at sign up. */
  module: string;
};

export type TradeTemplate = {
  key: string;
  name: string;
  /** One line shown with the trade at sign up. */
  description: string;
  words: TradeWords;
  /**
   * The stages in order. Null for repair, whose stages are the job statuses
   * themselves, shown in the words they always had.
   */
  stages: readonly TradeStage[] | null;
  /** Questions asked at intake, beyond the client. Null: the repair device form. */
  intakeFields: readonly IntakeField[] | null;
  /** The intake field that identifies the item (a plate number), kept as its serial. */
  identifierField?: string;
  /** Whether a job carries an item at all (a clearing agent's does not). */
  hasItem: boolean;
  /** Whether finished work carries a warranty. */
  warranty: boolean;
  /** Sells goods and takes no jobs: starts without the jobs module (ADR-015). */
  shop?: boolean;
  /** Whether the business can build its own stages from scratch. */
  custom?: boolean;
};

const YES_NO = "yesno" as const;

const REPAIR_WORDS: TradeWords = {
  item: "device",
  items: "devices",
  worker: "technician",
  workers: "technicians",
  module: "Repairs",
};

/** Stages that mirror the repair path, for trades that repair other things. */
const REPAIR_LIKE_STAGES: readonly TradeStage[] = [
  { key: "received", label: "Received", clientLabel: "Received", phase: "RECEIVED" },
  { key: "checking", label: "Diagnosing", clientLabel: "Diagnosis", phase: "DIAGNOSING" },
  { key: "approval", label: "Awaiting approval", clientLabel: "Awaiting your approval", phase: "AWAITING_APPROVAL" },
  { key: "waiting_parts", label: "Waiting for parts", clientLabel: "Waiting for parts", phase: "WAITING_FOR_PARTS" },
  { key: "repair", label: "In repair", clientLabel: "In repair", phase: "IN_REPAIR" },
  { key: "ready", label: "Ready for pickup", clientLabel: "Ready for collection", phase: "READY_FOR_PICKUP" },
  { key: "collected", label: "Collected", clientLabel: "Collected", phase: "COMPLETED" },
];

/** The same path in servicing words: a generator is serviced, not repaired. */
const SERVICE_STAGES: readonly TradeStage[] = REPAIR_LIKE_STAGES.map((s) =>
  s.key === "repair" ? { ...s, label: "Servicing", clientLabel: "Being serviced" } : s,
);

/** A shop that also turns jobs on uses them for orders to pack and hand over. */
const ORDER_STAGES: readonly TradeStage[] = [
  { key: "ordered", label: "Ordered", clientLabel: "Order received", phase: "RECEIVED" },
  { key: "packing", label: "Packing", clientLabel: "Being packed", phase: "IN_REPAIR" },
  { key: "ready", label: "Ready", clientLabel: "Ready for collection", phase: "READY_FOR_PICKUP" },
  { key: "done", label: "Handed over", clientLabel: "Handed over", phase: "COMPLETED" },
];

export const TRADE_TEMPLATES: readonly TradeTemplate[] = [
  {
    key: "repair",
    name: "Phone and computer repair",
    description: "Phones, laptops, tablets and computers, from intake to handover.",
    words: REPAIR_WORDS,
    stages: null,
    intakeFields: null,
    hasItem: true,
    warranty: true,
  },
  {
    key: "appliance",
    name: "Electronics and appliance repair",
    description: "TVs, fridges, cookers, air conditioners and sound systems.",
    words: { item: "appliance", items: "appliances", worker: "technician", workers: "technicians", module: "Repairs" },
    stages: REPAIR_LIKE_STAGES,
    intakeFields: [
      { key: "applianceType", label: "Appliance type", type: "select", options: ["TV", "Fridge", "Cooker", "Air conditioner", "Sound system", "Other"], required: true },
      { key: "brand", label: "Brand", type: "text" },
      { key: "model", label: "Model", type: "text" },
      { key: "serial", label: "Serial number", type: "text" },
      { key: "accessories", label: "Accessories left with it", type: "text" },
    ],
    identifierField: "serial",
    hasItem: true,
    warranty: true,
  },
  {
    key: "equipment",
    name: "Generator, power and medical equipment servicing",
    description: "Service and repair of generators, power equipment and clinic equipment.",
    words: { item: "equipment", items: "equipment", worker: "technician", workers: "technicians", module: "Service jobs" },
    stages: SERVICE_STAGES,
    intakeFields: [
      { key: "equipmentType", label: "Equipment type", type: "text", required: true },
      { key: "brand", label: "Brand", type: "text" },
      { key: "model", label: "Model", type: "text" },
      { key: "serial", label: "Serial number", type: "text" },
      { key: "site", label: "Site", type: "text" },
      { key: "serviceContract", label: "Under a service contract", type: YES_NO },
    ],
    identifierField: "serial",
    hasItem: true,
    warranty: true,
  },
  {
    key: "garage",
    name: "Garage and panel beating",
    description: "Mechanical work, panel beating and paint, with insurance approvals.",
    words: { item: "vehicle", items: "vehicles", worker: "mechanic", workers: "mechanics", module: "Vehicles" },
    stages: [
      { key: "received", label: "Received", clientLabel: "Received", phase: "RECEIVED" },
      { key: "assessment", label: "Assessment", clientLabel: "Being assessed", phase: "DIAGNOSING" },
      { key: "approval", label: "Waiting for approval", clientLabel: "Awaiting your approval", phase: "AWAITING_APPROVAL" },
      { key: "waiting_parts", label: "Waiting for parts", clientLabel: "Waiting for parts", phase: "WAITING_FOR_PARTS" },
      { key: "panel", label: "Panel work", clientLabel: "Repair under way", phase: "IN_REPAIR" },
      { key: "paint", label: "Painting", clientLabel: "Repair under way", phase: "IN_REPAIR" },
      { key: "quality", label: "Quality check", clientLabel: "Final checks", phase: "IN_REPAIR" },
      { key: "ready", label: "Ready for collection", clientLabel: "Ready for collection", phase: "READY_FOR_PICKUP" },
      { key: "released", label: "Released", clientLabel: "Released", phase: "COMPLETED" },
    ],
    intakeFields: [
      { key: "plate", label: "Plate number", type: "text", required: true, keepOnClient: true },
      { key: "make", label: "Make", type: "text", keepOnClient: true },
      { key: "model", label: "Model", type: "text", keepOnClient: true },
      { key: "year", label: "Year", type: "number", keepOnClient: true },
      { key: "colour", label: "Colour", type: "text", keepOnClient: true },
      { key: "mileage", label: "Mileage (km)", type: "number" },
      { key: "insurer", label: "Insurer", type: "text" },
      { key: "claimNumber", label: "Claim number", type: "text" },
      { key: "itemsLeft", label: "Items left in the vehicle", type: "text" },
    ],
    identifierField: "plate",
    hasItem: true,
    warranty: true,
  },
  {
    key: "printing",
    name: "Printing and branding",
    description: "Design, proofs, printing and branded items, with client approval of each proof.",
    words: { item: "order", items: "orders", worker: "designer", workers: "designers", module: "Orders" },
    stages: [
      { key: "brief", label: "Brief received", clientLabel: "Order received", phase: "RECEIVED" },
      { key: "design", label: "Design", clientLabel: "Being designed", phase: "DIAGNOSING" },
      { key: "proof", label: "Proof sent for approval", clientLabel: "Proof ready for your approval", phase: "AWAITING_APPROVAL" },
      { key: "printing", label: "Printing", clientLabel: "Printing", phase: "IN_REPAIR" },
      { key: "finishing", label: "Finishing", clientLabel: "Finishing", phase: "IN_REPAIR" },
      { key: "ready", label: "Ready", clientLabel: "Ready for collection", phase: "READY_FOR_PICKUP" },
      { key: "delivered", label: "Delivered", clientLabel: "Delivered", phase: "COMPLETED" },
    ],
    intakeFields: [
      { key: "product", label: "Product", type: "select", options: ["Business cards", "Flyers", "Banner", "T shirts", "Branded items", "Other"], required: true },
      { key: "quantity", label: "Quantity", type: "number", required: true },
      { key: "size", label: "Size", type: "text" },
      { key: "material", label: "Material", type: "text" },
      { key: "colours", label: "Colours", type: "text" },
      { key: "artworkSupplied", label: "Client brings the artwork", type: YES_NO },
      { key: "neededBy", label: "Needed by", type: "date" },
    ],
    hasItem: true,
    warranty: false,
  },
  {
    key: "tailoring",
    name: "Tailoring and fashion",
    description: "Made to measure garments, fittings and alterations.",
    words: { item: "garment", items: "garments", worker: "tailor", workers: "tailors", module: "Garments" },
    stages: [
      { key: "measured", label: "Measured", clientLabel: "Order received", phase: "RECEIVED" },
      { key: "cutting", label: "Cutting", clientLabel: "In progress", phase: "IN_REPAIR" },
      { key: "sewing", label: "Sewing", clientLabel: "In progress", phase: "IN_REPAIR" },
      { key: "fitting", label: "Fitting", clientLabel: "Ready for your fitting", phase: "IN_REPAIR" },
      { key: "adjustments", label: "Adjustments", clientLabel: "Final touches", phase: "IN_REPAIR" },
      { key: "ready", label: "Ready", clientLabel: "Ready for collection", phase: "READY_FOR_PICKUP" },
      { key: "collected", label: "Collected", clientLabel: "Collected", phase: "COMPLETED" },
    ],
    intakeFields: [
      { key: "garment", label: "Garment", type: "text", required: true },
      { key: "fabric", label: "Fabric", type: "select", options: ["Client's own", "From the shop"] },
      { key: "quantity", label: "Quantity", type: "number" },
      { key: "occasionDate", label: "Occasion date", type: "date" },
      { key: "chest", label: "Chest (cm)", type: "number", keepOnClient: true },
      { key: "waist", label: "Waist (cm)", type: "number", keepOnClient: true },
      { key: "hips", label: "Hips (cm)", type: "number", keepOnClient: true },
      { key: "length", label: "Length (cm)", type: "number", keepOnClient: true },
      { key: "sleeve", label: "Sleeve (cm)", type: "number", keepOnClient: true },
      { key: "shoulder", label: "Shoulder (cm)", type: "number", keepOnClient: true },
      { key: "neck", label: "Neck (cm)", type: "number", keepOnClient: true },
      { key: "inseam", label: "Inseam (cm)", type: "number", keepOnClient: true },
    ],
    hasItem: true,
    warranty: false,
  },
  {
    key: "installer",
    name: "Solar, CCTV, networking and electrical installation",
    description: "Site surveys, quotes, installation and handover.",
    words: { item: "installation", items: "installations", worker: "installer", workers: "installers", module: "Installations" },
    stages: [
      { key: "request", label: "Request", clientLabel: "Request received", phase: "RECEIVED" },
      { key: "survey", label: "Site survey", clientLabel: "Site survey", phase: "DIAGNOSING" },
      { key: "approval", label: "Quote approval", clientLabel: "Quote ready for your approval", phase: "AWAITING_APPROVAL" },
      { key: "materials", label: "Waiting for materials", clientLabel: "Getting materials", phase: "WAITING_FOR_PARTS" },
      { key: "installation", label: "Installation", clientLabel: "Installation under way", phase: "IN_REPAIR" },
      { key: "testing", label: "Testing", clientLabel: "Testing", phase: "IN_REPAIR" },
      { key: "handed_over", label: "Handed over", clientLabel: "Handed over", phase: "COMPLETED" },
    ],
    intakeFields: [
      { key: "siteAddress", label: "Site address", type: "text", required: true },
      { key: "systemType", label: "System", type: "select", options: ["Solar", "CCTV", "Networking", "Electrical", "Other"], required: true },
      { key: "size", label: "Size or number of points", type: "text" },
      { key: "mounting", label: "Roof or wall type", type: "text" },
      { key: "siteContact", label: "Contact on site", type: "text" },
    ],
    hasItem: true,
    warranty: true,
  },
  {
    key: "furniture",
    name: "Furniture and upholstery",
    description: "Made to order furniture, reupholstery and delivery.",
    words: { item: "piece", items: "pieces", worker: "carpenter", workers: "carpenters", module: "Orders" },
    stages: [
      { key: "ordered", label: "Order taken", clientLabel: "Order received", phase: "RECEIVED" },
      { key: "design", label: "Design agreed", clientLabel: "Design ready for your approval", phase: "AWAITING_APPROVAL" },
      { key: "materials", label: "Waiting for materials", clientLabel: "Getting materials", phase: "WAITING_FOR_PARTS" },
      { key: "frame", label: "Frame", clientLabel: "In the workshop", phase: "IN_REPAIR" },
      { key: "upholstery", label: "Upholstery", clientLabel: "In the workshop", phase: "IN_REPAIR" },
      { key: "finishing", label: "Finishing", clientLabel: "Finishing", phase: "IN_REPAIR" },
      { key: "ready", label: "Ready", clientLabel: "Ready for delivery", phase: "READY_FOR_PICKUP" },
      { key: "delivered", label: "Delivered", clientLabel: "Delivered", phase: "COMPLETED" },
    ],
    intakeFields: [
      { key: "itemType", label: "Item", type: "text", required: true },
      { key: "dimensions", label: "Dimensions", type: "text" },
      { key: "material", label: "Wood or fabric", type: "text" },
      { key: "colour", label: "Colour", type: "text" },
      { key: "deliveryAddress", label: "Delivery address", type: "text" },
      { key: "deliveryDate", label: "Delivery date", type: "date" },
    ],
    hasItem: true,
    warranty: true,
  },
  {
    key: "signs",
    name: "Signs and billboards",
    description: "Design, fabrication and installation of signs and billboards.",
    words: { item: "sign", items: "signs", worker: "fabricator", workers: "fabricators", module: "Orders" },
    stages: [
      { key: "brief", label: "Brief", clientLabel: "Order received", phase: "RECEIVED" },
      { key: "design", label: "Design", clientLabel: "Being designed", phase: "DIAGNOSING" },
      { key: "approval", label: "Approval", clientLabel: "Design ready for your approval", phase: "AWAITING_APPROVAL" },
      { key: "fabrication", label: "Fabrication", clientLabel: "Being made", phase: "IN_REPAIR" },
      { key: "installation", label: "Installation", clientLabel: "Installation under way", phase: "IN_REPAIR" },
      { key: "handed_over", label: "Handed over", clientLabel: "Handed over", phase: "COMPLETED" },
    ],
    intakeFields: [
      { key: "signType", label: "Sign type", type: "text", required: true },
      { key: "size", label: "Size", type: "text" },
      { key: "material", label: "Material", type: "text" },
      { key: "lighting", label: "Lit sign", type: YES_NO },
      { key: "siteAddress", label: "Site address", type: "text" },
      { key: "installDate", label: "Install date", type: "date" },
      { key: "permitNeeded", label: "Permit needed", type: YES_NO },
    ],
    hasItem: true,
    warranty: true,
  },
  {
    key: "clearing",
    name: "Clearing and forwarding",
    description: "Documents, customs, release and delivery of consignments.",
    words: { item: "consignment", items: "consignments", worker: "agent", workers: "agents", module: "Consignments" },
    stages: [
      { key: "documents", label: "Documents received", clientLabel: "Documents received", phase: "RECEIVED" },
      { key: "declared", label: "Declared", clientLabel: "Declared to customs", phase: "IN_REPAIR" },
      { key: "cleared", label: "Customs cleared", clientLabel: "Cleared by customs", phase: "IN_REPAIR" },
      { key: "released", label: "Released", clientLabel: "Released", phase: "READY_FOR_PICKUP" },
      { key: "delivered", label: "Delivered", clientLabel: "Delivered", phase: "COMPLETED" },
    ],
    intakeFields: [
      { key: "billNumber", label: "Bill of lading or airway bill", type: "text", required: true },
      { key: "consignee", label: "Consignee", type: "text" },
      { key: "goods", label: "Goods", type: "text", required: true },
      { key: "port", label: "Port or border", type: "text" },
    ],
    // Kept as the job's serial, so the job search finds a consignment by its bill.
    identifierField: "billNumber",
    hasItem: false,
    warranty: false,
  },
  {
    key: "retail",
    name: "Shop",
    description: "Sell at the till with barcodes, stock and receipts.",
    words: { item: "order", items: "orders", worker: "attendant", workers: "attendants", module: "Orders" },
    stages: ORDER_STAGES,
    intakeFields: [{ key: "goods", label: "Goods ordered", type: "text", required: true }],
    hasItem: false,
    warranty: false,
    shop: true,
  },
  {
    key: "wholesale",
    name: "Wholesale and distribution",
    description: "Packs, wholesale prices, credit limits and what clients owe.",
    words: { item: "order", items: "orders", worker: "attendant", workers: "attendants", module: "Orders" },
    stages: ORDER_STAGES,
    intakeFields: [{ key: "goods", label: "Goods ordered", type: "text", required: true }],
    hasItem: false,
    warranty: false,
    shop: true,
  },
  {
    key: "custom",
    name: "Something else",
    description: "Name your own stages and the questions you ask at intake.",
    words: { item: "item", items: "items", worker: "staff member", workers: "staff", module: "Jobs" },
    stages: [
      { key: "received", label: "Received", clientLabel: "Received", phase: "RECEIVED" },
      { key: "working", label: "In progress", clientLabel: "In progress", phase: "IN_REPAIR" },
      { key: "ready", label: "Ready", clientLabel: "Ready for collection", phase: "READY_FOR_PICKUP" },
      { key: "done", label: "Handed over", clientLabel: "Handed over", phase: "COMPLETED" },
    ],
    intakeFields: [{ key: "item", label: "Item", type: "text", required: true }],
    hasItem: true,
    warranty: false,
    custom: true,
  },
];

export const TRADE_KEYS = TRADE_TEMPLATES.map((t) => t.key);
export const DEFAULT_TRADE_KEY = "repair";

/** The template for a stored trade; an unknown or empty one reads as repair. */
export function tradeTemplate(key: string | null | undefined): TradeTemplate {
  return TRADE_TEMPLATES.find((t) => t.key === key) ?? TRADE_TEMPLATES[0];
}

/** Limits that keep a business's own stage list usable. */
export const MAX_STAGES = 12;
export const MAX_CUSTOM_FIELDS = 8;
