import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

import { DATABASE_ID, PAGE_LIKE, SAFE, SHORT_LENGTH, shortId, shortNumber } from "./short-ref";

/**
 * Readable addresses for record pages.
 *
 * A record page used to be reachable only by its database id
 * (/jobs/cmx62vwpz000do001k97lhuex). The address now carries the reference
 * people already use for the record:
 *
 *   numbered   the document number without the company name, slashes as
 *              hyphens: EAGLE-INFO-TECH/JOB/2026/12/0001 -> JOB-2026-12-0001
 *   coded      the record's own code: a stock item's SKU, an account's code
 *   short      records with neither get the last 8 characters of their id
 *
 * Old addresses keep working: anything that is not a readable reference is
 * treated as an id, exactly as before. Every lookup is scoped to the caller's
 * organisation, so a reference from one organisation never opens another's
 * record. The page still does its own permission checks on the id it gets back.
 */

type Numbered = { type: "numbered"; table: string; column: string; idColumn?: string };
type Coded = { type: "coded"; table: string; column: string };
type Short = { type: "short"; table: string };

const KINDS = {
  job: { type: "numbered", table: "Job", column: "jobNumber" },
  invoice: { type: "numbered", table: "Invoice", column: "invoiceNumber" },
  quotation: { type: "numbered", table: "Quotation", column: "quoteNumber" },
  creditNote: { type: "numbered", table: "CreditNote", column: "creditNoteNumber" },
  deliveryNote: { type: "numbered", table: "DeliveryNote", column: "deliveryNoteNumber" },
  sale: { type: "numbered", table: "Sale", column: "saleNumber" },
  purchaseRequest: { type: "numbered", table: "PurchaseRequest", column: "requestNumber" },
  supplierBill: { type: "numbered", table: "SupplierBill", column: "billNumber" },
  supplierCredit: { type: "numbered", table: "SupplierCredit", column: "creditNumber" },
  stockCount: { type: "numbered", table: "StockCount", column: "countNumber" },
  goodsReceived: { type: "numbered", table: "GoodsReceived", column: "grnNumber" },
  // The receipt page is addressed by its payment; the number lives on Receipt.
  receipt: { type: "numbered", table: "Receipt", column: "receiptNumber", idColumn: "paymentId" },
  part: { type: "coded", table: "Part", column: "sku" },
  account: { type: "coded", table: "ChartOfAccount", column: "code" },
  client: { type: "short", table: "Client" },
  supplier: { type: "short", table: "Supplier" },
  lead: { type: "short", table: "Lead" },
  fieldVisit: { type: "short", table: "FieldVisit" },
  // Old addresses carry the end of the id; they still open (see recordId).
  refund: { type: "numbered", table: "Refund", column: "refundNumber" },
  purchaseOrder: { type: "short", table: "PurchaseOrder" },
} as const satisfies Record<string, Numbered | Coded | Short>;

export type RecordKind = keyof typeof KINDS;

/** Table and column names come from KINDS above, never from a request. */
const name = (identifier: string) => Prisma.raw(`"${identifier}"`);

async function orgSlug(orgId: string): Promise<string | null> {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { slug: true } });
  return org?.slug ?? null;
}

const likeEscape = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

async function idFromShortId(table: string, idColumn: string, ref: string, orgId: string): Promise<string | null> {
  if (ref.length < SHORT_LENGTH || !/^[a-z0-9]+$/.test(ref)) return null;
  const rows = await prisma.$queryRaw<{ id: string }[]>(
    Prisma.sql`SELECT ${name(idColumn)} AS id FROM ${name(table)} WHERE "orgId" = ${orgId} AND ${name(idColumn)} LIKE ${`%${likeEscape(ref)}`} LIMIT 2`,
  );
  return rows.length === 1 ? rows[0].id : null;
}

/**
 * The database id for whatever is in the address. A readable reference is
 * looked up inside `orgId`; anything else comes back unchanged, to be treated
 * as an id by the page (which finds nothing, and shows "not found", if it is
 * neither).
 */
export async function recordId(kind: RecordKind, ref: string, orgId: string | null | undefined): Promise<string> {
  if (!orgId || !ref || DATABASE_ID.test(ref) || !SAFE.test(ref)) return ref;
  const spec: Numbered | Coded | Short = KINDS[kind];
  try {
    if (spec.type === "coded") {
      const rows = await prisma.$queryRaw<{ id: string }[]>(
        Prisma.sql`SELECT "id" FROM ${name(spec.table)} WHERE "orgId" = ${orgId} AND lower(${name(spec.column)}) = ${ref.toLowerCase()} LIMIT 2`,
      );
      if (rows.length === 1) return rows[0].id;
      return (await idFromShortId(spec.table, "id", ref, orgId)) ?? ref;
    }
    if (spec.type === "numbered") {
      const idColumn = spec.idColumn ?? "id";
      // Narrow by how the number ends (its sequence), then compare short forms:
      // the address does not say which hyphens were slashes.
      const tail = ref.slice(ref.lastIndexOf("-") + 1);
      const [rows, slug] = await Promise.all([
        prisma.$queryRaw<{ id: string; number: string }[]>(
          Prisma.sql`SELECT ${name(idColumn)} AS id, ${name(spec.column)} AS number FROM ${name(spec.table)} WHERE "orgId" = ${orgId} AND ${name(spec.column)} ILIKE ${`%${likeEscape(tail)}`} LIMIT 2000`,
        ),
        orgSlug(orgId),
      ]);
      const wanted = ref.toUpperCase();
      // Links are built without knowing the company name, so the address may
      // or may not still carry it; both forms name the same record.
      const matches = rows.filter(
        (row) => row.id && (shortNumber(row.number, slug)?.toUpperCase() === wanted || shortNumber(row.number, null)?.toUpperCase() === wanted),
      );
      if (matches.length === 1) return matches[0].id;
      return (await idFromShortId(spec.table, idColumn, ref, orgId)) ?? ref;
    }
    return (await idFromShortId(spec.table, "id", ref, orgId)) ?? ref;
  } catch {
    return ref;
  }
}

/** The reference to show in the address for a record the caller may already see. */
export async function recordRef(kind: RecordKind, id: string, orgId: string | null | undefined): Promise<string> {
  if (!orgId || !id) return id;
  const spec: Numbered | Coded | Short = KINDS[kind];
  try {
    if (spec.type === "short") return shortId(id);
    const idColumn = spec.type === "numbered" ? (spec.idColumn ?? "id") : "id";
    const rows = await prisma.$queryRaw<{ value: string | null }[]>(
      Prisma.sql`SELECT ${name(spec.column)} AS value FROM ${name(spec.table)} WHERE "orgId" = ${orgId} AND ${name(idColumn)} = ${id} LIMIT 1`,
    );
    const value = rows[0]?.value;
    if (!value) return shortId(id);
    if (spec.type === "coded") return SAFE.test(value) && !DATABASE_ID.test(value) && !PAGE_LIKE.test(value) ? value : shortId(id);
    const short = shortNumber(value, await orgSlug(orgId));
    return short && !PAGE_LIKE.test(short) ? short : shortId(id);
  } catch {
    return id;
  }
}
