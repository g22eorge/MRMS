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
