/** Rules of the branding form that are worth saying once and testing on their own. */

const CODE_MIN = 2;
const CODE_MAX = 12;

/**
 * Why this document code may not be saved; null when it may.
 *
 * A new code is short, because it is printed in every document number. The
 * code a workspace already holds is accepted as it is: a new workspace starts
 * with one made from its name, which can be longer, and refusing that would
 * stop the owner saving anything else on the form.
 */
export function documentCodeRefusal(wanted: string, current: string | null | undefined): string | null {
  const code = wanted.trim();
  if (code && code.toUpperCase() === (current ?? "").trim().toUpperCase()) return null;
  if (code.length < CODE_MIN) return `Document code: needs at least ${CODE_MIN} characters`;
  if (code.length > CODE_MAX) return `Document code: can be at most ${CODE_MAX} characters`;
  return null;
}

/** The validator's wording for a field, in plain words. */
export function plainFieldProblem(message: string): string {
  const m = message.match(/^Too (small|big): expected (string|number) to (?:have|be) [<>]=(\d+(?:\.\d+)?)/);
  if (!m) return message;
  const [, size, kind, n] = m;
  if (kind === "string") return size === "small" ? `needs at least ${n} characters` : `can be at most ${n} characters`;
  return size === "small" ? `must be at least ${n}` : `must be at most ${n}`;
}
