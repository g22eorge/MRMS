import { Prisma, type JournalEntryStatus } from "@prisma/client";

import type { Db } from "@/lib/prisma";

export type JournalListFilter = {
  orgId: string;
  /** The period, inclusive at both ends. */
  from: Date;
  to: Date;
  status?: JournalEntryStatus;
  /** Matched, case ignored, against the description, reference and entry number. */
  search?: string;
  /** Entries this person may not see (lib/finance/salary-privacy.ts). */
  excludeIds?: string[];
};

/** A LIKE pattern that matches the text literally. */
function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * The ids of one page of the journal list: the newest day first and, within a
 * day, the entry made last first.
 *
 * Entries the system writes (payments, refunds) carry a time of day, while a
 * dated entry (an expense, a manual entry) sits at midnight, so ordering by the
 * stored timestamp put a morning payment above an expense recorded after it.
 * The day is taken in `timeZone`, the zone the list shows its dates in.
 */
export async function journalPageIds(
  db: Db,
  filter: JournalListFilter,
  page: { skip: number; take: number },
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
): Promise<string[]> {
  const conditions = [
    Prisma.sql`"orgId" = ${filter.orgId}`,
    Prisma.sql`"date" >= ${filter.from}`,
    Prisma.sql`"date" <= ${filter.to}`,
  ];
  if (filter.status) conditions.push(Prisma.sql`"status"::text = ${filter.status}`);
  const search = filter.search?.trim();
  if (search) {
    const pattern = containsPattern(search);
    conditions.push(
      Prisma.sql`("description" ILIKE ${pattern} OR "reference" ILIKE ${pattern} OR "entryNumber" ILIKE ${pattern})`,
    );
  }

  if (filter.excludeIds?.length) conditions.push(Prisma.sql`NOT ("id" = ANY(${filter.excludeIds}))`);

  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "JournalEntry"
    WHERE ${Prisma.join(conditions, " AND ")}
    ORDER BY (("date" AT TIME ZONE 'UTC') AT TIME ZONE ${timeZone})::date DESC,
             "createdAt" DESC,
             "entryNumber" DESC
    OFFSET ${page.skip} LIMIT ${page.take}
  `;
  return rows.map((row) => row.id);
}
