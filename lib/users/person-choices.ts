/**
 * Who a "pick a person" box may offer.
 *
 * A removed account (`User.deletedAt`, see `lib/users/delete-user.ts`) keeps
 * its row so old records still show the name, but it is nobody to choose any
 * more. Two rules, one for each kind of box:
 *
 * - A filter leaves removed people out, unless one is the value already
 *   chosen: a link or bookmark that filters by them must still show which
 *   person it is filtering by. Archived people stay, because their old work
 *   is still worth finding.
 * - A box that gives work to someone offers only people who can do it:
 *   never a removed or an archived (inactive) person.
 *
 * Rows that name a removed person are not touched by either rule.
 */
type Person = { id: string; deletedAt?: Date | null; isActive?: boolean | null };

export function peopleForFilter<T extends Person>(people: T[], selectedId?: string | null): T[] {
  return people.filter((person) => !person.deletedAt || (Boolean(selectedId) && person.id === selectedId));
}

export function peopleForAssignment<T extends Person>(people: T[]): T[] {
  return people.filter((person) => !person.deletedAt && person.isActive !== false);
}

/** The condition a write must put on the person it is about to give work to. */
export const CAN_BE_GIVEN_WORK = { isActive: true, deletedAt: null } as const;
