/**
 * What a client's 1 to 5 rating of a finished job leads to. The owner's
 * decisions (2026-12-05): a 1 or 2 opens a complaint for staff to follow up;
 * a 4 or 5 is then offered the public review link; a 3 is recorded only.
 */
export const LOWEST_RATING = 1;
export const HIGHEST_RATING = 5;

/** A whole number from 1 to 5, or null for anything else a form can send. */
export function parseRating(raw: unknown): number | null {
  const text = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
  if (!/^[1-5]$/.test(text)) return null;
  return Number(text);
}

export function ratingOpensComplaint(rating: number): boolean {
  return rating <= 2;
}

export function ratingShowsReviewLink(rating: number): boolean {
  return rating >= 4;
}

/** The complaint text when a low rating came with no comment. */
export function lowRatingDescription(rating: number, comment: string | null): string {
  const said = comment?.trim();
  return said ? `Rated ${rating} out of 5 after delivery: ${said}` : `Rated ${rating} out of 5 after delivery. No comment was left.`;
}
