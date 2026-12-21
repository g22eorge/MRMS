/**
 * A trade's intake answers (lib/trades/templates.ts): what is saved on a job,
 * what is kept on the client for the next job, and what is missing.
 *
 * Pure: shared by the intake form and the server.
 */
import type { TradeTemplate } from "./templates";

export type IntakeAnswers = Record<string, string>;

/** Only the trade's own questions, trimmed, with empty answers dropped. */
export function cleanIntakeAnswers(template: TradeTemplate, raw: Record<string, unknown> | null | undefined): IntakeAnswers {
  const fields = template.intakeFields ?? [];
  const out: IntakeAnswers = {};
  for (const field of fields) {
    const value = raw?.[field.key];
    if (typeof value !== "string") continue;
    const trimmed = value.trim().slice(0, 500);
    if (trimmed) out[field.key] = trimmed;
  }
  return out;
}

/** The first required question left unanswered, as a sentence; null when none is. */
export function missingIntakeAnswer(template: TradeTemplate, answers: IntakeAnswers): string | null {
  const missing = (template.intakeFields ?? []).find((f) => f.required && !answers[f.key]);
  return missing ? `${missing.label} is required.` : null;
}

/** The answers kept on the client for the next job (a tailor's measurements, a garage's vehicle). */
export function answersKeptOnClient(template: TradeTemplate, answers: IntakeAnswers): IntakeAnswers {
  const kept = new Set((template.intakeFields ?? []).filter((f) => f.keepOnClient).map((f) => f.key));
  return Object.fromEntries(Object.entries(answers).filter(([key]) => kept.has(key)));
}

type Fields = TradeTemplate["intakeFields"];

/** The day kept details were last taken (measurements), saved beside them. */
export const KEPT_ON = "_keptOn";

/** The day kept details were taken, as YYYY-MM-DD, or null. */
export function keptOnDate(saved: unknown): string | null {
  if (!saved || typeof saved !== "object") return null;
  const v = (saved as Record<string, unknown>)[KEPT_ON];
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

/** Saved answers (a JSON column) as plain strings; anything else is dropped. */
function asAnswers(saved: unknown): IntakeAnswers {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  const out: IntakeAnswers = {};
  for (const [key, value] of Object.entries(saved as Record<string, unknown>)) {
    if (typeof value === "string" && value.trim()) out[key] = value.trim();
    else if (typeof value === "number" && Number.isFinite(value)) out[key] = String(value);
  }
  return out;
}

/**
 * A returning client's kept answers (a tailor's measurements, a garage's
 * vehicle) filled into the questions still empty. What staff already typed
 * stays as typed.
 */
export function prefillKeptAnswers(fields: Fields, details: Record<string, string>, saved: unknown): Record<string, string> {
  const kept = asAnswers(saved);
  const out = { ...details };
  for (const field of fields ?? []) {
    if (!field.keepOnClient) continue;
    if ((out[field.key] ?? "").trim()) continue;
    if (kept[field.key]) out[field.key] = kept[field.key];
  }
  return out;
}

/**
 * The answers a repeat order starts with: everything the earlier job was told,
 * except dates (a new order has its own needed by day).
 */
export function repeatOrderAnswers(fields: Fields, saved: unknown): Record<string, string> {
  const answers = asAnswers(saved);
  const out: Record<string, string> = {};
  for (const field of fields ?? []) {
    if (field.type === "date") continue;
    if (answers[field.key]) out[field.key] = answers[field.key];
  }
  return out;
}

/** A job's intake answers in question order, as label and value, for the job page. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A date answer as people read it: "2027-01-09" is "9 Jan 2027". A calendar date, so no time zone. */
export function readableDateAnswer(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return value;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : value;
}

export function intakeAnswerRows(fields: Fields, saved: unknown): { key: string; label: string; value: string }[] {
  const answers = asAnswers(saved);
  const rows: { key: string; label: string; value: string }[] = [];
  const asked = new Set<string>();
  for (const field of fields ?? []) {
    asked.add(field.key);
    if (answers[field.key]) {
      const value = field.type === "date" ? readableDateAnswer(answers[field.key]) : answers[field.key];
      rows.push({ key: field.key, label: field.label, value });
    }
  }
  // An answer to a question the business has since removed is still shown.
  for (const [key, value] of Object.entries(answers)) {
    if (!asked.has(key)) rows.push({ key, label: key, value });
  }
  return rows;
}
