/**
 * A custom trade's own intake questions ("Something else"): what the owner
 * types in Settings, cleaned into questions the job form can ask. The first
 * question names the job's item, so it is always required.
 *
 * Pure: shared by the settings page, the trade loader and their tests.
 */
import { MAX_CUSTOM_FIELDS, type IntakeField } from "./templates";

export const INTAKE_TYPES = ["text", "number", "date", "yesno"] as const;
type IntakeType = (typeof INTAKE_TYPES)[number];

export const INTAKE_TYPE_LABEL: Record<IntakeType, string> = {
  text: "Words",
  number: "Number",
  date: "Date",
  yesno: "Yes or no",
};

export type IntakeFormRow = { label: string; type: string; required: boolean; keep: boolean };

function keyFor(label: string, taken: Set<string>): string {
  const words = label.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 4);
  const base = words.length ? words[0] + words.slice(1).map((w) => w[0].toUpperCase() + w.slice(1)).join("") : "question";
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}${n}`;
  taken.add(key);
  return key;
}

/** The questions from the form, blanks left out, at most MAX_CUSTOM_FIELDS. */
export function intakeFieldsFromForm(rows: readonly IntakeFormRow[]): IntakeField[] {
  const taken = new Set<string>();
  const out: IntakeField[] = [];
  for (const row of rows) {
    const label = row.label.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!label || out.length >= MAX_CUSTOM_FIELDS) continue;
    const type = (INTAKE_TYPES as readonly string[]).includes(row.type) ? (row.type as IntakeType) : "text";
    out.push({ key: keyFor(label, taken), label, type, required: out.length === 0 || row.required, keepOnClient: row.keep || undefined });
  }
  if (out[0]) out[0] = { ...out[0], type: out[0].type === "yesno" ? "text" : out[0].type, required: true };
  return out;
}

/** Saved questions read back, or null when none are saved or they are unreadable. */
export function readIntakeFields(saved: unknown): IntakeField[] | null {
  if (!Array.isArray(saved) || saved.length === 0) return null;
  const fields: IntakeField[] = [];
  for (const raw of saved.slice(0, MAX_CUSTOM_FIELDS)) {
    if (!raw || typeof raw !== "object") return null;
    const f = raw as Record<string, unknown>;
    if (typeof f.key !== "string" || typeof f.label !== "string" || !(INTAKE_TYPES as readonly string[]).includes(String(f.type))) return null;
    fields.push({ key: f.key, label: f.label, type: f.type as IntakeType, required: f.required === true, keepOnClient: f.keepOnClient === true || undefined });
  }
  return fields;
}
