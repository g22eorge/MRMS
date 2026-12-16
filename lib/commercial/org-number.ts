import { prisma, type Db } from "@/lib/prisma";

/**
 * Org-scoped document numbering (Option A: org-prefixed, globally unique).
 *
 * The document-number columns (jobNumber, saleNumber, grnNumber, …) are declared
 * globally `@unique`, but the generators produce per-org sequences — so a second
 * org's first document of the period collides with the first org's and P2002s,
 * blocking the second tenant from transacting.
 *
 * Fix without a schema migration: prefix every generated number with the org's
 * uppercased slug. `Organization.slug` is `@unique`, and uppercasing is a
 * bijection over the slug charset ([a-z0-9-]), so the tag is itself globally
 * unique — which makes the full number globally unique while keeping the
 * existing `@unique` columns and all global lookups (public status page,
 * invoice findUnique) working unchanged.
 */
export function orgNumberTag(slug: string | null | undefined) {
  const normalized = (slug ?? "").trim().toUpperCase();
  return normalized || "ORG";
}

/**
 * Is this document code already claimed by a different org?
 *
 * The document-number columns are globally `@unique` while the counters are
 * per-org, so two orgs sharing a code compose the same number and the second
 * one's write fails. The code is what keeps them apart, which makes its
 * uniqueness a hard requirement rather than a nicety.
 */
export async function documentCodeTakenByAnotherOrg(orgId: string, code: string): Promise<boolean> {
  const wanted = code.trim().toUpperCase();
  if (!wanted) return false;
  const rows = await prisma.documentBrandingSettings.findMany({
    select: { orgId: true, id: true, quotePrefix: true },
  });

  const ownerOf = (r: { orgId: string | null; id: string }) => r.orgId ?? r.id;
  const codeOf = (r: { quotePrefix: string | null }) => String(r.quotePrefix ?? "").trim().toUpperCase();

  // Keeping the code you already have is always allowed. Several orgs share
  // "EIS" today from the old shared default; enforcing uniqueness against them
  // retroactively would lock every one of them out of saving Branding at all.
  // So this grandfathers what exists and only blocks NEW collisions.
  const own = rows.find((r) => ownerOf(r) === orgId);
  if (own && codeOf(own) === wanted) return false;

  return rows.some((r) => {
    const owner = ownerOf(r);
    // The shared 'singleton' row belongs to nobody, so it never blocks a claim.
    return owner !== orgId && owner !== "singleton" && codeOf(r) === wanted;
  });
}

/**
 * Default document code for an org that has never set one: derived from its
 * globally-unique slug, so a brand-new tenant is collision-free on day one
 * instead of inheriting the shared "EIS" default.
 */
export function defaultDocumentCodeForSlug(slug: string | null | undefined) {
  return orgNumberTag(slug);
}

/**
 * Highest trailing sequence for `inner` (e.g. "GRN-2026-") across existing
 * numbers, tolerating both tagged ("ACME-GRN-2026-0007") and legacy untagged
 * ("GRN-2026-0007") values so the sequence continues smoothly post-transition.
 * Parses numerically (not string-sorted), which also fixes the >9999 wrap bug.
 */
export function maxNumberSequence(inner: string, numbers: string[]) {
  const escaped = inner.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`${escaped}(\\d+)`);
  let max = 0;
  for (const value of numbers) {
    const match = value.match(re);
    if (!match) continue;
    const n = Number(match[1]);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return max;
}

/**
 * Org numbering config sourced from Branding settings (quotePrefix, e.g. "EIS",
 * and sequencePadLength). Cached briefly per org so the numbering path — which
 * runs inside interactive transactions — doesn't pay a branding round-trip on
 * every allocation. Branding rarely changes; a short TTL is plenty.
 */
type OrgNumberConfig = { prefix: string; pad: number };
// Satisfied by both the global client and a transaction client. The read must
// run on the caller's connection so it does not sit outside an open write tx.
type NumberConfigDb = Pick<Db, "documentBrandingSettings" | "organization">;
const numberConfigCache = new Map<string, { value: OrgNumberConfig; expires: number }>();
const NUMBER_CONFIG_TTL_MS = 60_000;

function configFromRow(row: { quotePrefix: string | null; sequencePadLength: number | null } | null): OrgNumberConfig | null {
  if (!row) return null;
  const prefix = String(row.quotePrefix ?? "EIS").trim().toUpperCase() || "EIS";
  const padNum = Number(row.sequencePadLength);
  return { prefix, pad: Number.isFinite(padNum) && padNum > 0 ? padNum : 4 };
}

export async function getOrgNumberConfig(orgId?: string, db: NumberConfigDb = prisma): Promise<OrgNumberConfig> {
  const key = orgId ?? "__default__";
  const now = Date.now();
  const cached = numberConfigCache.get(key);
  if (cached && cached.expires > now) return cached.value;

  let value: OrgNumberConfig = { prefix: "EIS", pad: 4 };
  // Prisma, not $queryRaw: unquoted `orgId` is a valid SQLite identifier and a
  // missing column on Postgres. A failed SELECT inside the numbering transaction
  // aborts the whole block (25P02); the catch that used to swallow it left the
  // following documentSequence.upsert looking like the failure.
  // Only the org's OWN row decides its code. The shared 'singleton' row is
  // consulted for padding alone: falling back to it for the prefix gave every
  // org without branding the same "EIS", and because the document-number
  // columns are globally unique, that made a second tenant's writes collide.
  if (orgId) {
    const row = await db.documentBrandingSettings.findFirst({
      where: { OR: [{ id: orgId }, { orgId }] },
      select: { quotePrefix: true, sequencePadLength: true },
    });
    const fromRow = configFromRow(row);
    if (fromRow) {
      value = fromRow;
    } else {
      const org = await db.organization.findUnique({ where: { id: orgId }, select: { slug: true } });
      const padRow = await db.documentBrandingSettings.findFirst({
        where: { id: "singleton" },
        select: { sequencePadLength: true },
      });
      const padNum = Number(padRow?.sequencePadLength);
      value = {
        prefix: orgNumberTag(org?.slug ?? null),
        pad: Number.isFinite(padNum) && padNum > 0 ? padNum : 4,
      };
    }
  } else {
    const row = await db.documentBrandingSettings.findFirst({
      where: { id: "singleton" },
      select: { quotePrefix: true, sequencePadLength: true },
    });
    value = configFromRow(row) ?? value;
  }
  numberConfigCache.set(key, { value, expires: now + NUMBER_CONFIG_TTL_MS });
  return value;
}

/** Drop a cached numbering config so a Branding change takes effect immediately. */
export function invalidateOrgNumberConfig(orgId?: string) {
  numberConfigCache.delete(orgId ?? "__default__");
}

/**
 * Universal document number: TAG-TYPE-YYMM-NNN (e.g. "EIS-INV-2612-0036").
 * Numbers issued before 2026-12 kept the longer TAG/TYPE/YYYY/MM/NNN and stay
 * as they are; the two never collide (one has slashes, the other none).
 *
 * TAG is the org's branding code (varies per company), TYPE is the document
 * kind (JOB, EST, INV, RCT, DN, CN, CMP, EXP, PR, PO, GRN, BILL, STC, XFR,
 * SAL), and NNN restarts at 001 every month per org+type. The sequence pad
 * honours the org's branding padding with a floor of 3.
 */
export const UNIVERSAL_NUMBER_PAD = 3;

export function composeUniversalNumber(tag: string, type: string, at: Date, seq: number, pad = UNIVERSAL_NUMBER_PAD) {
  const yy = String(at.getFullYear() % 100).padStart(2, "0");
  const mm = String(at.getMonth() + 1).padStart(2, "0");
  return `${tag}-${type}-${yy}${mm}-${String(seq).padStart(Math.max(UNIVERSAL_NUMBER_PAD, pad), "0")}`;
}

function isUniqueViolation(error: unknown) {
  return error instanceof Error && "code" in error && (error as { code?: string }).code === "P2002";
}

/**
 * Next universal number for an org+type+month, e.g. "EIS-INV-2609-001".
 *
 * The sequence lives on DocumentSequence(orgId, type, year, month) and is
 * advanced inside its own short transaction, so concurrent creators can never
 * compute the same value — this replaces every read-max generator. Monthly
 * counters start at zero: these strings carry the month (and new codes like
 * EST), so they can never equal a legacy number and need no seeding from
 * history. The counter carried on from the slashed form to the compact one, so
 * a month never repeats a sequence. Old numbers are grandfathered untouched.
 *
 * `taken` is an exact-match check against the model's globally-@unique
 * column. It only ever fires when two orgs share a branding tag; the loop
 * then skips past the taken value so the second tenant keeps transacting.
 */
export async function nextUniversalNumber(
  orgId: string,
  type: string,
  opts?: { at?: Date; taken?: (candidate: string) => Promise<boolean> },
): Promise<string> {
  const at = opts?.at ?? new Date();
  const year = at.getFullYear();
  const month = at.getMonth() + 1;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    let candidate: string;
    try {
      candidate = await prisma.$transaction(async (tx) => {
        // On the tx client: the interactive tx holds Turso's single
        // connection, so the branding read must not use the global client.
        const { prefix, pad } = await getOrgNumberConfig(orgId, tx);
        const seq = await tx.documentSequence.upsert({
          where: { orgId_type_year_month: { orgId, type, year, month } },
          create: { orgId, type, year, month, value: 1 },
          update: { value: { increment: 1 } },
          select: { value: true },
        });
        return composeUniversalNumber(prefix, type, at, seq.value, pad);
      });
    } catch (error) {
      // Lost a concurrent upsert race on a fresh month row — the winner's
      // row exists now, so retrying lands on the update path.
      if (isUniqueViolation(error) && attempt < 24) continue;
      throw error;
    }
    if (!opts?.taken || !(await opts.taken(candidate))) return candidate;
  }
  throw new Error(`Could not allocate a unique ${type} number for this organisation.`);
}

/**
 * Next expense number for an org: TAG-EXP-YYMM-NNN (e.g. EIS-EXP-2609-001).
 * Monthly atomic counter — the sequence restarts at 001 every month.
 * Legacy Exp/… numbers stay grandfathered; manual overrides bypass this.
 */
export async function nextExpenseNumber(orgId: string, now = new Date()) {
  return nextUniversalNumber(orgId, "EXP", {
    at: now,
    taken: async (candidate) =>
      Boolean(await prisma.expense.findFirst({ where: { expenseNumber: candidate }, select: { id: true } })),
  });
}

/**
 * A short document code for a brand-new organisation: the initials of its name
 * ("Kampala Phone Clinic" -> "KPC"), or the first letters of a one-word name.
 * `taken` holds every code already in use, uppercased; a clash gets a number
 * ("KPC2"). Falls back to the slug tag, which is unique by construction.
 *
 * Only onboarding calls this. An existing organisation keeps the code it has:
 * its numbers are already printed on documents.
 */
export function shortDocumentCode(name: string, slug: string, taken: ReadonlySet<string>): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  let base = words.length >= 2 ? words.map((word) => word[0]).join("").slice(0, 5) : (words[0] ?? "").slice(0, 3);
  if (base.length < 2) base = "";
  if (!base) return orgNumberTag(slug);
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    if (!taken.has(`${base}${n}`)) return `${base}${n}`;
  }
  return orgNumberTag(slug);
}

/** Every document code in use: the saved ones, and each slug tag an org without a saved code falls back to. */
export async function documentCodesInUse(db: Pick<Db, "documentBrandingSettings" | "organization"> = prisma): Promise<Set<string>> {
  const [rows, orgs] = await Promise.all([
    db.documentBrandingSettings.findMany({ select: { quotePrefix: true } }),
    db.organization.findMany({ select: { slug: true } }),
  ]);
  const codes = new Set<string>();
  for (const row of rows) {
    const code = String(row.quotePrefix ?? "").trim().toUpperCase();
    if (code) codes.add(code);
  }
  for (const org of orgs) codes.add(orgNumberTag(org.slug));
  return codes;
}
