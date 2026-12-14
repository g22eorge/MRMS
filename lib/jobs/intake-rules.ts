/**
 * What the job intake form needs, said on the step that holds the box. The
 * form and the server action read the same rules, so nothing is refused at the
 * last step that an earlier one let through.
 */
import { isPlausiblePhone } from "@/lib/phone";
import { WRONG_EMAIL, WRONG_PHONE, isEmailOrEmpty } from "@/lib/repairs/request-slip";

export const NAME_MISSING = "Enter the client's name.";
export const PHONE_MISSING = "Enter a phone number.";
export const ISSUE_TOO_SHORT = "Say a little more about the problem.";
export const FUTURE_DATE = "That date is in the future. Check it.";
export const WRONG_DATE = "That date does not look right. Check it.";
export const SAME_SERIAL = "Another device here has this serial number.";
export const MAX_DEVICES = 10;

export type IntakeClient = { fullName: string; phone: string; email: string };

/**
 * `phoneIsKnown`: a client already holds this number. Some old records hold one
 * that cannot be dialled, and their next repair must still be booked in.
 */
export function clientProblems(client: IntakeClient, phoneIsKnown: boolean): Partial<Record<keyof IntakeClient, string>> {
  const problems: Partial<Record<keyof IntakeClient, string>> = {};
  if (client.fullName.trim().length < 2) problems.fullName = NAME_MISSING;
  if (!client.phone.trim()) problems.phone = PHONE_MISSING;
  else if (!phoneIsKnown && !isPlausiblePhone(client.phone)) problems.phone = WRONG_PHONE;
  if (!isEmailOrEmpty(client.email)) problems.email = WRONG_EMAIL;
  return problems;
}

export const issueTooShort = (issue: string): boolean => issue.trim().length < 5;

/** Whether an earlier device in the same booking already has this one's serial. */
export function repeatsSerial(serials: Array<string | null | undefined>, index: number): boolean {
  const own = plain(serials[index]);
  return own !== "" && serials.slice(0, index).some((other) => plain(other) === own);
}

/**
 * What is wrong with the day a device came in; left empty, it came in now. A
 * date box takes a year of five digits, which is no date at all. A few minutes'
 * grace, for a phone whose clock runs fast.
 */
export function receivedDateProblem(value: string | null | undefined, now: number = Date.now()): string | undefined {
  if (!value) return undefined;
  const at = new Date(value).getTime();
  if (Number.isNaN(at)) return WRONG_DATE;
  return at > now + 10 * 60_000 ? FUTURE_DATE : undefined;
}

type Named = { fullName: string; organization?: string | null };
const plain = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Whether booking in under `typed` would put another name on `existing`. A
 * number typed wrong, or a phone two people share, must not rename a client.
 */
export function wouldRename(existing: Named, typed: Named): boolean {
  if (plain(existing.fullName) !== plain(typed.fullName)) return true;
  return Boolean(plain(existing.organization) && plain(typed.organization)) && plain(existing.organization) !== plain(typed.organization);
}
