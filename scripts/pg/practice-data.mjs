/**
 * Turns a dump of a working database into practice data: the same shapes, none
 * of the business.
 *
 *   node scripts/pg/practice-data.mjs            # rewrites db/init/01-data.sql
 *   node scripts/pg/practice-data.mjs <file>
 *
 * `bun run pg:anonymise` runs it on its own output. That script takes out names
 * and phone numbers it knows about. This one works the other way round: nothing
 * a person typed is kept. Every text column is either on the KEEP list (enums
 * and wording the app itself wrote), or has a rule in RULES that writes made up
 * text; a filled column with neither stops the run. So a column added later is
 * a failed run, not a leak.
 *
 * What changes:
 *   text      names, companies, devices, faults, notes, stock, links, addresses
 *   ids       every record id, so none matches a record on a live site
 *   money     each group of linked records (a job with its invoice, payments,
 *             receipts and journal lines) is multiplied by its own random
 *             factor. Totals still add up, and a wrong total is still wrong.
 *
 * What stays: how many records there are and how they link, statuses, dates,
 * document numbers with their gaps and repeats, and which fields are empty.
 *
 * The random part is made fresh on each run and never written down.
 */
import { createHmac, randomBytes, randomInt } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const NULL = "\\N";

/** Tables whose rows are settings or wording the app shipped with. */
const KEEP_TABLES = new Set([
  "_prisma_migrations", "AiKnowledgeArticle", "AiOrgSettings", "ChartOfAccount", "CommunicationPolicy",
  "CommunicationTemplate", "DocumentBrandingSettings", "DocumentSequence", "NotificationPreferences", "Organization",
  "OrgModuleGrant", "PaymentReminderSettings", "RepairRequestSequence", "UserPermission",
]);

/** Text columns whose values come from the app, not from a person. */
const KEEP = new Set([
  "Account.providerId", "Account.password", "AiPromptLog.promptVersion", "AiPromptLog.model", "AiPromptLog.mode",
  "AiPromptLog.contextSummary", "Branch.name", "DeliveryNote.deliveryNoteNumber", "Expense.expenseNumber",
  "Invoice.invoiceNumber", "InvoiceLine.sourceType", "Job.jobNumber", "Job.invoiceNumber", "Job.quotationNumber",
  "Job.repairTimeline", "JournalEntry.entryNumber", "JournalLine.description", "Lead.lostReason", "LeadActivity.note",
  "Photo.label", "Photo.mimeType", "Quotation.quoteNumber", "Receipt.receiptNumber", "Receipt.voidReason",
  "RepairRequest.requestNumber", "RepairRequest.preferredDropoffDate", "RepairRequest.preferredDropoffTime",
  "RepairRequest.dispatchDate", "RepairRequest.expectedArrivalTime", "RepairRequest.preferredPickupDate",
  "RepairRequest.preferredPickupTime", "RepairRequest.deliveryFeeResponsibility", "Sale.saleNumber",
  "StockTransfer.transferNumber", "User.name", "User.email", "UserAccessAudit.detail",
]);

/** Columns that hold money, by table. Any other column with cents stops the run. */
const MONEY = {
  CashierShift: ["openingCash"],
  Expense: ["amount", "paidAmount"],
  Invoice: ["totalAmount", "paidAmount"],
  InvoiceLine: ["unitPrice", "discountAmount", "taxAmount", "lineTotal", "costAtSale"],
  Job: ["costEstimate", "finalCost", "externalTechFee"],
  JournalEntry: ["totalAmount"],
  JournalLine: ["debit", "credit"],
  Lead: ["estimatedValue"],
  Part: ["unitCost", "sellingPrice"],
  Payment: ["amount"],
  Quotation: ["subtotal", "discountAmount", "vatAmount", "totalAmount"],
  QuotationItem: ["unitPrice", "discount", "lineTotal"],
  Receipt: ["amount"],
  Sale: ["subtotal", "discountAmount", "vatAmount", "totalAmount", "paidAmount"],
  SaleItem: ["unitPrice", "lineTotal", "costAtSale"],
  TechnicianPayout: ["amount"],
};

/** Links that carry an amount from one record to the next. */
const MONEY_LINKS = {
  Invoice: ["jobId"],
  InvoiceLine: ["invoiceId"],
  Payment: ["invoiceId", "saleId"],
  Receipt: ["paymentId", "saleId", "invoiceId"],
  SaleItem: ["saleId"],
  Quotation: ["convertedToInvoiceId", "jobId"],
  QuotationItem: ["quotationId"],
  TechnicianPayout: ["jobId"],
  JournalLine: ["journalEntryId"],
  JournalEntry: ["reference"],
};

// ── Made up wording ─────────────────────────────────────────────────────────
// Kept as untidy as a counter makes it: half-filled models, a brand typed into
// the model, lower case.
const DEVICES = {
  MAC: [["Apple", "MacBook Air 13 2019"], ["Apple", "MacBook Pro 14"], ["MacBook", "Air"], ["macbook pro", "13inch"], ["Apple", "iMac 24"], ["Apple", "**"], ["Mac mini", "M2"], ["Apple", ""]],
  WINDOWS_PC: [["Dell", "Latitude 5420"], ["HP", "ProBook 450 G8"], ["Lenovo", "ThinkPad T14"], ["lenovo", "Unknown"], ["HP Pavilion", "Pavilion 15"], ["Acer", "Aspire 5"], ["DELL INC", "DELL"], ["Asus", "Asus"]],
  PHONE_IPHONE: [["Apple", "iPhone 13"], ["iphone", "12"], ["Apple", "iPhone 11 Pro"], ["iPhone", "XR Black"], ["Apple", "iPhone 14 Plus"]],
  PHONE_ANDROID: [["Samsung", "Galaxy A54"], ["Tecno", "Spark 20"], ["Google pixel", "pixel"], ["Samsung", "S21"], ["Infinix", "Hot 40"]],
  OTHER: [["Epson Printer", "Epson"], ["Apple", "iPad 9"], ["Samsung", "Galaxy Tab A8"], ["Canon", "Pixma"], ["JBL", "Speaker"]],
};
const PRODUCTS = [
  "Laptop charger 65W Type-C", "Laptop charger 45W small pin", "Phone cable USB-C 1m", "HDMI cable 2m", "Wireless mouse",
  "USB keyboard", "Laptop bag 15 inch", "Laptop sleeve 13 inch", "Screen protector", "Power cable", "USB hub 7 in 1",
  "Memory 8GB DDR4", "Memory 16GB DDR4", "SSD 256GB", "SSD 512GB NVMe", "Hard drive 1TB", "Laptop battery 4 cell",
  "Laptop keyboard UK", "Phone screen OLED", "Phone battery", "Refurbished laptop i5 8/256", "Refurbished laptop i7 16/512",
  "Mini PC i5 8/512", "Desktop tower i3 8/256", "Monitor 24 inch", "Webcam 1080p", "Printer ink black", "Router dual band",
  "3 pin plug", "Laptop stand",
];
const FAULTS = [
  "Does not power on", "not powering", "Battery drains fast", "Cracked screen, touch still works", "Keyboard keys not responding",
  "Not charging", "Slow, freezes after start up", "Water spill on the keyboard", "No sound from the speakers", "Broken hinges",
  "Overheats and switches off", "Screen flickers", "Wi-Fi keeps dropping", "Camera not focusing", "Stuck on the logo",
];
const WORK = ["Battery replacement", "Screen replaced and tested", "Board cleaned and dried", "keyboard replacement", "System software installed again", "Charging port replaced", "Fan cleaned, thermal paste renewed", "BIOS flashed"];
const PARTS_USED = ["Battery", "Screen", "Keyboard", "Charging port", "Fan", "none", "SSD 256GB", "Hinge set"];
const FINDINGS = ["Battery worn out", "Display connector loose", "Liquid marks on the board", "Short circuit near the charging port", "Storage failing", "Keyboard membrane damaged", "No fault found on the board"];
const EXPENSES = ["Delivery fees", "Shop rent", "Internet bundle", "Generator fuel", "Staff lunch", "Cleaning", "Staff allowance", "Stationery", "Transport to supplier"];

const RULES = {
  "AiFeedback.question": () => "How do I add inventory items?",
  "AiFeedback.answer": () => "Open Inventory, choose Add Part, enter the name, the price and the quantity, then save.",
  "AiPromptLog.questionRedacted": (c) => c.pick(["How do I create a new job?", "How do I add an inventory item?", "How do I issue an invoice?", "What should I focus on today?", "Repair job number: EIS/2026/0000\\nDevice: Example laptop (WINDOWS_PC)\\nReported issue: Not charging"]),
  "Branch.address": (c) => `Plot ${c.n}, Example Road, Kampala`,
  "Branch.phone": (c) => c.phone(),
  "Campaign.name": () => "Example laptop offer",
  "Campaign.body": () => "Refurbished laptops at a good price this week.\\n\\nReply YES to see what is in stock.",
  "Client.fullName": (c) => `Client ${c.code(6)}`,
  "Client.phone": (c) => c.phone(),
  "Client.email": (c) => `client-${c.n}@example.test`,
  "Client.organization": (c) => `Example ${c.pick(["Traders", "Hotel", "School", "Clinic", "Media", "Safaris", "Church", "Foundation"])} ${c.n}`,
  "Client.address": (c) => `Plot ${c.n}, Kampala`,
  "Client.notes": () => "Prefers a call before collection.",
  "DeliveryNote.deliveredByName": (c) => `Staff ${c.n}`,
  "DeliveryNote.receivedByName": (c) => `Client ${c.n}`,
  "DeliveryNoteItem.description": (c) => c.pick(PRODUCTS),
  "Device.brand": (c) => c.device()[0],
  "Device.model": (c) => c.device()[1] || "Unknown",
  "Device.serialOrImei": (c) => `TEST-SERIAL-${c.n}`,
  "Device.accessories": (c) => c.pick(["Charger", "Case", "Bag and charger", "none", "None"]),
  "Device.physicalNotes": (c) => c.pick(["Scratches on the lid", "Cracked back", "Two screws missing", "not powering", "Clean"]),
  "DiagnosisReport.summary": (c) => `The device was brought in with this report: ${c.pick(FAULTS).toLowerCase()}. The assessment confirms the fault.`,
  "DiagnosisReport.findings": (c) => `${c.pick(FINDINGS)}. No other fault was seen during testing.`,
  "DiagnosisReport.recommendedWork": (c) => `${c.pick(WORK)}, then a full function test.`,
  "DiagnosisReport.riskNotes": () => "The device will be tested after repair. Parts fitted carry the supplier's warranty.",
  "Expense.description": (c) => c.expense(),
  "FieldVisit.address": (c) => `Plot ${c.n}, Kampala`,
  "FieldVisit.contactName": (c) => `Contact ${c.n}`,
  "FieldVisit.contactPhone": (c) => c.phone(),
  "FieldVisit.notes": () => "Check two computers on site",
  "FieldVisit.outcomeNotes": () => "Both computers updated and working",
  "FieldVisit.signoffName": (c) => `Signoff ${c.n}`,
  "Invoice.subject": (c, v) => /^Invoice from quotation [\w/-]+$/.test(v) ? v : c.pick(PRODUCTS),
  "Invoice.notes": (c, v) => /^Converted from quotation [\w/-]+$/.test(v) ? v : "Thank you.",
  "InvoiceLine.description": (c, v) => v.startsWith("Repair") ? `Repair — ${c.pick(DEVICES.WINDOWS_PC).join(" ")}` : c.part() ?? c.pick(PRODUCTS),
  "Job.brand": (c) => c.device()[0],
  "Job.model": (c) => c.device()[1],
  "Job.serialOrImei": (c) => `TEST-SERIAL-${c.n}`,
  "Job.accessories": (c) => c.pick(["Charger", "Case", "Bag and charger", "none", "None"]),
  "Job.physicalNotes": (c) => c.pick(["Scratches on the lid", "Cracked back", "Two screws missing", "not powering", "Clean"]),
  "Job.softwareRequestedNotes": (c) => c.pick(["Office install", "windows installation"]),
  "Job.issueDescription": (c) => c.pick(FAULTS),
  "Job.statusNote": (c) => c.pick(["Waiting for the client to approve the price", "Part ordered", "Client will collect tomorrow"]),
  "Job.diagnosisNotes": (c) => c.pick(FINDINGS),
  "Job.externalDiagnosis": (c) => c.pick(FINDINGS),
  "Job.clientConversationNote": (c) => c.pick(["Client approved by phone", "Client asked for a day to decide", "Client OK with the price"]),
  "Job.partsNeeded": (c) => c.pick(PARTS_USED),
  "Job.workDone": (c) => c.pick(WORK),
  "Job.partsReplaced": (c) => c.pick(PARTS_USED),
  "Job.deliveredTo": (c) => c.pick(["Client", "Client's driver", "Client sent a rider"]),
  "JournalEntry.description": (c, v) => {
    const expense = /^(Expense EXP-[\d-]+) — .*?( \(backfill\))?$/.exec(v);
    if (expense) return `${expense[1]} — ${EXPENSES[0]}${expense[2] ?? ""}`;
    return /^Payment received \(receipt [\w/-]+\)$/.test(v) ? v : "Journal entry";
  },
  "JournalEntry.reference": (c, v) => /^[a-z]+:\w+(:reversal)?$/.test(v) ? v : "manual",
  "Lead.fullName": (c) => `Lead ${c.code(6)}`,
  "Lead.phone": (c) => c.phone(),
  "Lead.email": (c) => `lead-${c.n}@example.test`,
  "Lead.organization": (c) => `Example ${c.pick(["Group Ltd", "school", "HEALTH CENTRE", "Consults", "gas", "International"])} ${c.n}`,
  "Lead.interest": (c) => c.pick(["Computer maintenance", "Laptops for the office", "Printer", "low price laptop", "Server storage"]),
  "Lead.notes": (c) => c.pick(["Asked for a price list by email", "Has a service provider, call again next month", "Needs two laptops", "Laptop", "Send options and the client confirms"]),
  "Part.sku": (c) => `SKU-${String(c.n).padStart(4, "0")}`,
  "Part.name": (c) => c.stockName(),
  "Part.manufacturer": (c) => c.pick(["Generic", "Dell", "Apple", "Samsung", "Accessories"]),
  "PartStockTransaction.reason": (c, v) => {
    const name = c.part() ?? PRODUCTS[0];
    const invoice = /^(Invoice [\w/-]+(?: voided)?): /.exec(v);
    if (invoice) return `${invoice[1]}: ${name}`;
    return v.startsWith("POS sale item") ? `POS sale item (${name})` : "Stock adjustment";
  },
  "Photo.url": (c) => `https://files.example.test/jobs/example-${c.n}.jpg`,
  "Photo.storageKey": (c) => `jobs/example-${c.n}.jpg`,
  "Quotation.notes": () => "Lead time: one week from the order.",
  "QuotationItem.description": (c) => c.part() ?? c.pick(PRODUCTS),
  "RepairRequest.customerName": (c) => `Customer ${c.code(6)}`,
  "RepairRequest.phone": (c) => c.phone(),
  "RepairRequest.email": (c) => `request-${c.n}@example.test`,
  "RepairRequest.alternateContactPerson": (c) => `Contact ${c.n}`,
  "RepairRequest.alternateContactPhone": (c) => c.phone(),
  "RepairRequest.brand": (c) => c.device()[0],
  "RepairRequest.model": (c) => c.device()[1] || "Unknown",
  "RepairRequest.serialNumber": (c) => `TEST-SERIAL-${c.n}`,
  "RepairRequest.problemDescription": (c) => c.pick(FAULTS),
  "RepairRequest.dropoffNotes": (c) => c.pick(["I will come after work", "Please call when it is ready"]),
  "RepairRequest.deliveryPersonName": (c) => `Courier ${c.n}`,
  "RepairRequest.deliveryPersonPhone": (c) => c.phone(),
  "RepairRequest.deliveryCompany": () => "Example Riders",
  "RepairRequest.deliveryNotes": () => "Please tell me the price before you start",
  "RepairRequest.pickupAddress": (c) => `Plot ${c.n}, Kampala`,
  // 192.0.2.0/24 is set aside for examples and belongs to nobody.
  "RepairRequest.submissionIp": (c) => `192.0.2.${(c.n % 250) + 1}`,
  "SaleItem.description": (c) => c.part() ?? c.pick(PRODUCTS),
  "StockLocation.name": (c) => ["Main shop", "Second shop"][c.n - 1] ?? `Shop ${c.n}`,
  "StockLocation.code": (c) => `EIS-SHOP-${String(c.n).padStart(3, "0")}`,
  "StockTransfer.note": () => "Stock for the second shop",
  "Supplier.name": (c) => `Supplier ${c.n}`,
  "Supplier.contactName": (c) => `Contact ${c.n}`,
  "Supplier.phone": (c) => c.phone(),
  "Supplier.email": (c) => `supplier-${c.n}@example.test`,
  "Supplier.address": (c) => `Plot ${c.n}, Kampala`,
  "User.phone": (c) => c.phone(),
};

// ── Reading and writing the COPY blocks ─────────────────────────────────────

/** Splits a plain dump into text and COPY blocks, in order. */
export function parseDump(sql) {
  const parts = [];
  let text = [];
  let block = null;
  for (const line of sql.split("\n")) {
    if (block) {
      if (line === "\\.") { parts.push(block); block = null; text = [line]; }
      else block.rows.push(line.split("\t"));
      continue;
    }
    text.push(line);
    const open = /^COPY public\.("?)(\w+)\1 \((.*)\) FROM stdin;$/.exec(line);
    if (open) {
      parts.push(text.join("\n"));
      text = [];
      block = { table: open[2], columns: open[3].split(",").map((c) => c.trim().replaceAll('"', "")), rows: [] };
    }
  }
  parts.push(text.join("\n"));
  return parts;
}

const render = (parts) =>
  parts.map((p) => typeof p === "string" ? p : p.rows.map((r) => r.join("\t")).join("\n")).filter((p) => p !== "").join("\n");

const isPlain = (v) => v === NULL || v === "" || v === "t" || v === "f" || /^-?\d+(\.\d+)?$/.test(v) || /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?$/.test(v) || /^[A-Z][A-Z_]*$/.test(v);
/** Record ids made by the app: long, no separators, letters and digits. */
const isMadeId = (v) => /^[A-Za-z0-9]{16,}$/.test(v) && /\d/.test(v);
const isIdColumn = (c) => c === "id" || c === "accountId" || c.endsWith("Id");

export function makePracticeData(sql) {
  const parts = parseDump(sql);
  const blocks = parts.filter((p) => typeof p !== "string");
  const salt = randomBytes(32);
  const digest = (text) => createHmac("sha256", salt).update(text).digest();
  const pickBy = (key, list) => list[digest(key).readUInt32BE(0) % list.length];

  // Ids first: the same length and a letter in front, so nothing that checks
  // their shape notices.
  const ids = new Map();
  const freshId = (id) => {
    if (!ids.has(id)) ids.set(id, `c${digest(`id:${id}`).toString("hex")}`.slice(0, Math.min(id.length, 60)));
    return ids.get(id);
  };
  for (const b of blocks) {
    if (b.table === "_prisma_migrations") continue;
    b.columns.forEach((column, i) => {
      if (!isIdColumn(column)) return;
      for (const row of b.rows) {
        const id = row[i];
        if (isMadeId(id)) freshId(id);
      }
    });
  }

  // Money: records that share an amount get one factor.
  const parent = new Map();
  const root = (x) => { let r = x; while (parent.get(r) !== r) r = parent.get(r); return r; };
  const join = (a, b) => { for (const x of [a, b]) if (!parent.has(x)) parent.set(x, x); parent.set(root(a), root(b)); };
  const key = (b, row) => { const i = b.columns.indexOf("id"); return row[i]; };
  for (const b of blocks) {
    if (!MONEY[b.table]) continue;
    for (const row of b.rows) {
      join(key(b, row), key(b, row));
      for (const link of MONEY_LINKS[b.table] ?? []) {
        const raw = row[b.columns.indexOf(link)];
        const to = link === "reference" ? raw?.split(":")[1] : raw;
        if (to && to !== NULL) join(key(b, row), to);
      }
    }
  }
  const cents = (v) => BigInt(v.includes(".") ? v.replace(/\.(\d*)$/, (_, d) => d.padEnd(2, "0").slice(0, 2)) : `${v}00`);
  const amounts = new Map();
  for (const b of blocks) for (const column of MONEY[b.table] ?? []) for (const row of b.rows) {
    const v = row[b.columns.indexOf(column)];
    if (v !== undefined && v !== NULL) (amounts.get(root(key(b, row))) ?? amounts.set(root(key(b, row)), []).get(root(key(b, row)))).push(cents(v));
  }
  const factor = new Map();
  for (const [group, list] of amounts) {
    // In twentieths, never one. Only factors that keep whole shillings whole.
    const fits = Array.from({ length: 28 }, (_, i) => BigInt(i + 9)).filter((f) => f !== 20n && list.every((a) => a % 100n !== 0n || (a * f) % 2000n === 0n));
    factor.set(group, fits.length ? fits[randomInt(fits.length)] : 40n);
  }
  const scale = (v, f) => {
    const n = cents(v) * f;
    const out = (n + (n < 0n ? -10n : 10n)) / 20n;
    const s = String(out < 0n ? -out : out).padStart(3, "0");
    return `${out < 0n ? "-" : ""}${s.slice(0, -2)}${v.includes(".") ? `.${s.slice(-2)}` : ""}`;
  };

  // Stock names once each, so a sale and its stock movement agree.
  const stock = new Map();
  const partBlock = blocks.find((b) => b.table === "Part");
  partBlock?.rows.forEach((row, i) => {
    const again = Math.floor(i / PRODUCTS.length);
    stock.set(key(partBlock, row), PRODUCTS[i % PRODUCTS.length] + (again ? ` (${"BCDEFGH"[again - 1] ?? again})` : ""));
  });

  let phones = 0;
  const problems = [];
  const redescribed = new Map();
  for (const b of blocks) {
    if (b.table === "_prisma_migrations") continue;
    const at = (row, column) => row[b.columns.indexOf(column)];
    const original = b.rows.map((r) => [...r]);
    b.rows.forEach((row, index) => {
      const was = original[index];
      const own = at(was, "id") ?? String(index);
      const device = at(was, "deviceId");
      const ctx = {
        n: index + 1,
        pick: (list) => pickBy(`${b.table}:${own}:${list[0]}`, list),
        code: (length) => digest(`code:${own}`).toString("hex").slice(0, length).toUpperCase(),
        // 0700 00x xxx: the block the tests already use for made up people.
        phone: () => `+25670000${String(++phones).padStart(4, "0")}`,
        device: () => pickBy(`device:${device && device !== NULL ? device : own}`, DEVICES[at(was, "deviceType")] ?? DEVICES.OTHER),
        part: () => stock.get(at(was, "partId")) ?? stock.get(at(was, "sourceId")),
        stockName: () => stock.get(own),
        expense: () => EXPENSES[index % EXPENSES.length],
      };
      b.columns.forEach((column, i) => {
        const value = was[i];
        if (value === NULL) return;
        const name = `${b.table}.${column}`;
        if (MONEY[b.table]?.includes(column)) { row[i] = scale(value, factor.get(root(own))); return; }
        if (isIdColumn(column)) {
          row[i] = ids.get(value) ?? value;
          return;
        }
        if (KEEP_TABLES.has(b.table) || KEEP.has(name)) return;
        if (RULES[name] && value !== "") { row[i] = RULES[name](ctx, value); return; }
        if (!isPlain(value)) problems.push(name);
        else if (/^-?\d+\.\d\d$/.test(value)) problems.push(`${name} (looks like money)`);
      });
      if (b.table === "Expense") redescribed.set(at(was, "expenseNumber"), at(row, "description"));
    });
  }
  if (problems.length) {
    throw new Error(`No rule for: ${[...new Set(problems)].join(", ")}. Add each to RULES or KEEP in scripts/pg/practice-data.mjs.`);
  }

  // The ledger repeats an expense's description, and quotes ids in references,
  // including those of payments that were deleted since.
  for (const b of blocks) {
    if (b.table !== "JournalEntry") continue;
    const d = b.columns.indexOf("description");
    const r = b.columns.indexOf("reference");
    for (const row of b.rows) {
      const m = /^Expense (EXP-[\d-]+) — /.exec(row[d]);
      if (m && redescribed.has(m[1])) row[d] = row[d].replace(`— ${EXPENSES[0]}`, `— ${redescribed.get(m[1])}`);
      row[r] = row[r].replace(/[A-Za-z0-9]{16,}/g, (id) => isMadeId(id) ? freshId(id) : id);
    }
  }
  return render(parts);
}

/** Every word this file can write, for a check that must not mistake one for a client's name. */
export const madeUpWords = [...new Set(readFileSync(fileURLToPath(import.meta.url), "utf8").toLowerCase().match(/[a-z]{3,}/g))];

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.resolve(process.argv[2] ?? path.join("db", "init", "01-data.sql"));
  writeFileSync(file, makePracticeData(readFileSync(file, "utf8")));
  console.log(`  practice data written to ${path.relative(process.cwd(), file)}`);
}
