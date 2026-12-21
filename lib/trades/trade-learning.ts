/**
 * A new trade's shared words get better as businesses use them (owner,
 * 2026-12-21). When a business on a new trade renames a stage, adds a stage or
 * a question, or rewrites a word or a client message, that is a suggestion for
 * the trade's shared words. One business's change stays its own. Once
 * LEARN_AFTER businesses make the same change, the shared words take it, so the
 * next business to sign up starts with it; on a trade listed at sign up the
 * change waits for a platform administrator's review first.
 *
 * Only labels and wording travel between businesses: never a client's name, a
 * price, a phone number or a job's notes. A suggestion is the business's
 * settings, never its jobs, and anything with a link, an address or a long
 * number in it is left out. A business's own words never change because of
 * another's: only the shared words for the next sign up do.
 *
 * Pure: the settings page, the server side and the tests share it.
 */
import { intakeFieldsFromForm } from "./intake-edit";
import { plainTradeName, type TradeDraft, type TradeWordsOverlay } from "./new-trade";
import { stageListProblems } from "./stage-rules";
import { MAX_CUSTOM_FIELDS, STAGE_PHASES, type IntakeField, type StagePhase, type TradeStage } from "./templates";

/** How many businesses must make the same change before the shared words take it. */
export const LEARN_AFTER = 2;

export type Suggestion = { field: string; fingerprint: string; value: unknown };

const PRIVATE = /(https?:|www\.|@|\.com\b|\.ug\b|\d{4,})/i;

function usable(text: string, max: number): boolean {
  // Digits split by spaces, dots or dashes ("0772 006 344") are still a number.
  const joined = text.replace(/(\d)[\s.\-()]+(?=\d)/g, "$1");
  return Boolean(text.trim()) && text.length <= max && !PRIVATE.test(text) && !PRIVATE.test(joined);
}

function plain(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

const WORD_FIELDS = ["item", "items", "worker", "workers"] as const;

/**
 * How a business's own settings differ from its trade's shared words, as
 * suggestions. Removals are never suggested: a stage or question one shop
 * drops may be one another shop needs.
 */
export function suggestionsFrom(
  shared: TradeDraft,
  own: { words: TradeWordsOverlay | null; stages: readonly TradeStage[]; intakeFields: readonly IntakeField[] | null },
): Suggestion[] {
  const out: Suggestion[] = [];

  if (own.words) {
    for (const f of WORD_FIELDS) {
      const mine = own.words.words[f];
      if (plain(mine) !== plain(shared.words.words[f]) && usable(mine, 30)) out.push({ field: `words.${f}`, fingerprint: plain(mine), value: mine });
    }
    if (plain(own.words.lineWord) !== plain(shared.words.lineWord) && usable(own.words.lineWord, 24)) {
      out.push({ field: "words.lineWord", fingerprint: plain(own.words.lineWord), value: own.words.lineWord });
    }
    for (const m of ["booked", "ready"] as const) {
      const mine = own.words.messages[m];
      if (plain(mine) !== plain(shared.words.messages[m]) && usable(mine, 160)) out.push({ field: `words.${m}`, fingerprint: plain(mine), value: mine });
    }
  }

  const sharedStages = new Map(shared.stages.map((s) => [s.key, s]));
  for (const stage of own.stages) {
    const theirs = sharedStages.get(stage.key);
    if (theirs) {
      if (plain(stage.label) !== plain(theirs.label) && usable(stage.label, 40)) {
        out.push({ field: `stage.label:${stage.key}`, fingerprint: plain(stage.label), value: stage.label });
      }
      if (plain(stage.clientLabel) !== plain(theirs.clientLabel) && usable(stage.clientLabel, 60)) {
        out.push({ field: `stage.client:${stage.key}`, fingerprint: plain(stage.clientLabel), value: stage.clientLabel });
      }
    } else if (stage.phase !== "RECEIVED" && stage.phase !== "COMPLETED" && stage.phase !== "REFERRED" && usable(stage.label, 40) && usable(stage.clientLabel, 60)) {
      // A stage the shared words lack, matched by its name and its group.
      out.push({
        field: "stage.add",
        fingerprint: `${plainTradeName(stage.label) || plain(stage.label)}|${stage.phase}`,
        value: { label: stage.label, clientLabel: stage.clientLabel, phase: stage.phase },
      });
    }
  }

  if (own.intakeFields) {
    const sharedFields = new Map(shared.intakeFields.map((f) => [f.key, f]));
    const sharedLabels = new Set(shared.intakeFields.map((f) => plain(f.label)));
    const ownKeys = new Set(own.intakeFields.map((f) => f.key));
    own.intakeFields.forEach((field, index) => {
      // The settings form makes a question's code from its words, so a renamed
      // question comes back with a new code: read it as the shared question in
      // the same place, when that one is gone from the business's list.
      const sameKey = sharedFields.get(field.key);
      const samePlace = shared.intakeFields[index];
      const theirs = sameKey ?? (samePlace && !ownKeys.has(samePlace.key) ? samePlace : undefined);
      if (theirs) {
        if (plain(field.label) !== plain(theirs.label) && usable(field.label, 40)) {
          out.push({ field: `intake.label:${theirs.key}`, fingerprint: plain(field.label), value: field.label });
        }
      } else if (!sharedLabels.has(plain(field.label)) && usable(field.label, 40)) {
        out.push({
          field: "intake.add",
          fingerprint: `${plainTradeName(field.label) || plain(field.label)}|${field.type}`,
          value: { label: field.label, type: field.type, keepOnClient: field.keepOnClient === true },
        });
      }
    });
  }
  return out;
}

/** Where an added stage goes: after the last stage of its group, or before the first of a later one. */
function insertStage(stages: readonly TradeStage[], added: TradeStage): TradeStage[] {
  const order = (p: string) => (STAGE_PHASES as readonly string[]).indexOf(p);
  let at = stages.length - 1; // never after the last, handed over stage
  for (let i = 0; i < stages.length; i++) {
    if (order(stages[i].phase) > order(added.phase)) {
      at = i;
      break;
    }
  }
  return [...stages.slice(0, at), added, ...stages.slice(at)];
}

/**
 * The shared words with one learned change in them, or null when the change
 * no longer fits (its stage or question is gone, or the stage list would break
 * a rule).
 */
export function applySuggestion(shared: TradeDraft, s: { field: string; value: unknown }): TradeDraft | null {
  const value = s.value;
  const [kind, key] = s.field.split(":");
  if (kind.startsWith("words.")) {
    const f = kind.slice("words.".length);
    if (typeof value !== "string") return null;
    const words = { ...shared.words, words: { ...shared.words.words }, messages: { ...shared.words.messages } };
    if ((WORD_FIELDS as readonly string[]).includes(f)) words.words[f as (typeof WORD_FIELDS)[number]] = value;
    else if (f === "lineWord") words.lineWord = value;
    else if (f === "booked" || f === "ready") words.messages[f] = value;
    else return null;
    return { ...shared, words };
  }
  if (kind === "stage.label" || kind === "stage.client") {
    if (typeof value !== "string" || !shared.stages.some((st) => st.key === key)) return null;
    const stages = shared.stages.map((st) => (st.key !== key ? st : kind === "stage.label" ? { ...st, label: value } : { ...st, clientLabel: value }));
    return { ...shared, stages };
  }
  if (kind === "stage.add") {
    const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
    const label = String(v.label ?? "");
    const phase = String(v.phase ?? "") as StagePhase;
    if (!label || !(STAGE_PHASES as readonly string[]).includes(phase)) return null;
    let code = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32) || "stage";
    const used = new Set(shared.stages.map((st) => st.key));
    for (let n = 2; used.has(code); n++) code = `${code}_${n}`;
    const stages = insertStage(shared.stages, { key: code, label, clientLabel: String(v.clientLabel ?? label) || label, phase });
    return stageListProblems(stages).length === 0 ? { ...shared, stages } : null;
  }
  if (kind === "intake.label") {
    if (typeof value !== "string" || !shared.intakeFields.some((f) => f.key === key)) return null;
    return { ...shared, intakeFields: shared.intakeFields.map((f) => (f.key === key ? { ...f, label: value } : f)) };
  }
  if (kind === "intake.add") {
    const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
    if (shared.intakeFields.length >= MAX_CUSTOM_FIELDS) return null;
    const added = intakeFieldsFromForm([
      ...shared.intakeFields.map((f) => ({ label: f.label, type: f.type, required: Boolean(f.required), keep: Boolean(f.keepOnClient) })),
      { label: String(v.label ?? ""), type: String(v.type ?? "text"), required: false, keep: v.keepOnClient === true },
    ]);
    if (added.length !== shared.intakeFields.length + 1) return null;
    // Earlier questions keep their codes, so jobs' answers still read.
    const intakeFields = [...shared.intakeFields, added[added.length - 1]];
    return { ...shared, intakeFields };
  }
  return null;
}

/** A learned change in plain words, for the review list. */
export function describeSuggestion(s: { field: string; value: unknown }, shared: TradeDraft | null): string {
  const [kind, key] = s.field.split(":");
  const v = s.value;
  const stage = shared?.stages.find((st) => st.key === key);
  const question = shared?.intakeFields.find((f) => f.key === key);
  const word: Record<string, string> = { item: "Item", items: "Items", worker: "Worker", workers: "Workers", lineWord: "Invoice line", booked: "Booked in message", ready: "Ready message" };
  if (kind.startsWith("words.")) return `${word[kind.slice(6)] ?? kind.slice(6)}: “${String(v)}”`;
  if (kind === "stage.label") return `Rename stage ${stage ? `“${stage.label}”` : key} to “${String(v)}”`;
  if (kind === "stage.client") return `Client words for ${stage ? `“${stage.label}”` : key}: “${String(v)}”`;
  if (kind === "stage.add") return `Add stage “${String((v as Record<string, unknown>)?.label ?? "")}”`;
  if (kind === "intake.label") return `Rename question ${question ? `“${question.label}”` : key} to “${String(v)}”`;
  if (kind === "intake.add") return `Add question “${String((v as Record<string, unknown>)?.label ?? "")}”`;
  return s.field;
}
