/**
 * A trade typed at sign up that is not on the list (owner, 2026-12-21).
 *
 * The business picks "Something else" and types its trade, say "Bakery". Ask
 * Duukar picks the closest listed trade, whose modules the business gets, and
 * drafts the trade's own words: what a job is called, the stages, the item and
 * worker, the intake questions and the lines of its client messages. The
 * business uses them at once and can edit them in Settings. The trade is saved
 * hidden, so the next business that types something similar gets the same
 * words; a platform administrator may then put it on the public list.
 *
 * Words only. A drafted trade never sets warranty, prices or terms: it runs on
 * the "Something else" trade, which has none, and every draft is cleaned here
 * before anything is saved.
 *
 * Pure: the drafting call, the sign up and their tests share it.
 */
import { stageListProblems } from "./stage-rules";
import { intakeFieldsFromForm } from "./intake-edit";
import { MAX_STAGES, STAGE_PHASES, TRADE_TEMPLATES, tradeTemplate, type IntakeField, type StagePhase, type TradeStage } from "./templates";

/** A business's own trade words, laid over the "Something else" trade. */
export type TradeWordsOverlay = {
  name: string;
  /** The listed trade it starts from: its modules and its look. */
  baseKey: string;
  words: { item: string; items: string; worker: string; workers: string; module: string };
  /** What the invoice line calls the work: "Baking". */
  lineWord: string;
  /** The client message lines, with {item} for the item. */
  messages: { booked: string; ready: string };
};

/** What a new trade carries: its words, stages and intake questions. */
export type TradeDraft = {
  words: TradeWordsOverlay;
  stages: TradeStage[];
  intakeFields: IntakeField[];
};

/** Listed trades a new one may start from: every trade that takes jobs but "Something else". */
export function baseTradeKeys(): string[] {
  return TRADE_TEMPLATES.filter((t) => t.stages !== null && !t.custom && !t.shop).map((t) => t.key);
}

const SMALL_WORDS = new Set(["and", "the", "a", "an", "of", "for", "my", "our", "shop", "services", "service", "business", "company", "ltd", "limited", "&"]);

/** A trade's name made plain for matching: "Bakeries & Cakes" → "bakery cake". */
export function plainTradeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !SMALL_WORDS.has(w))
    .map((w) => (w.length > 4 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join(" ")
    .trim();
}

/** A trade's name as typed, tidied for showing: "  bakery and cakes " → "Bakery and cakes". */
export function tidyTradeName(name: string): string {
  const t = name.replace(/[^\p{L}\p{N} &'-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
}

/** Whether a typed name is the same trade as a saved one (its name or a synonym). */
export function sameTrade(typed: string, saved: { slug: string; synonyms: readonly string[] }): boolean {
  const plain = plainTradeName(typed);
  if (!plain) return false;
  const names = [saved.slug, ...saved.synonyms];
  if (names.includes(plain)) return true;
  // One name inside the other: "bakery" and "bakery cake" are one trade, but
  // "car wash" and "car repair" are two, though they share a word.
  const words = plain.split(" ");
  return names.some((n) => {
    const other = n.split(" ");
    const [short, long] = words.length <= other.length ? [words, new Set(other)] : [other, new Set(words)];
    return short.length > 0 && short.every((w) => long.has(w));
  });
}

/** A listed trade whose name the typed one plainly is ("garage" → Garage and panel beating). */
export function listedTradeNamed(typed: string): string | null {
  const plain = plainTradeName(typed);
  if (!plain) return null;
  for (const t of TRADE_TEMPLATES) {
    if (t.custom || t.shop || t.stages === null) continue;
    const words = new Set([...plainTradeName(t.name).split(" "), plainTradeName(t.words.module), plainTradeName(t.words.worker)]);
    if (plain.split(" ").every((w) => words.has(w))) return t.key;
  }
  return null;
}

const NO_LINKS = /(https?:|www\.|@|\.com\b|\.ug\b|\d{4,})/i;

function cleanWord(value: unknown, fallback: string, max = 30): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!text || NO_LINKS.test(text) || !/^[\p{L} '-]+$/u.test(text)) return fallback;
  return text.slice(0, max).toLowerCase();
}

function cleanLine(value: unknown, fallback: string): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!text || NO_LINKS.test(text) || text.length > 160 || !/^[\p{L}\p{N} ,.'!?{}-]+$/u.test(text)) return fallback;
  return text;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The draft that needs no Ask Duukar: the base trade's words and stages under
 * the typed name. Used when the model cannot be reached, and to fill anything
 * a model's draft leaves unusable.
 */
export function draftFromBase(name: string, baseKey: string): TradeDraft {
  const base = tradeTemplate(baseKey);
  return {
    words: {
      name,
      baseKey: base.key,
      words: { ...base.words, module: "Jobs" },
      lineWord: capitalise(base.words.item),
      messages: { booked: "We have your {item}.", ready: "Your {item} is ready." },
    },
    stages: [...(base.stages ?? [])],
    intakeFields: [...(base.intakeFields ?? [])],
  };
}

/**
 * A model's draft, cleaned into one that is safe to save, or the base trade's
 * own for any part that is not. Never throws.
 */
export function cleanDraft(name: string, raw: unknown): TradeDraft {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const baseKey = baseTradeKeys().includes(String(r.baseKey)) ? String(r.baseKey) : "custom";
  const fallback = draftFromBase(name, baseKey === "custom" ? "custom" : baseKey);
  const w = (r.words && typeof r.words === "object" ? r.words : {}) as Record<string, unknown>;
  const fw = fallback.words.words;
  const words = {
    item: cleanWord(w.item, fw.item),
    items: cleanWord(w.items, fw.items),
    worker: cleanWord(w.worker, fw.worker),
    workers: cleanWord(w.workers, fw.workers),
    module: "Jobs",
  };
  const m = (r.messages && typeof r.messages === "object" ? r.messages : {}) as Record<string, unknown>;
  const lineWordRaw = typeof r.lineWord === "string" ? r.lineWord : "";
  const lineWord = cleanWord(lineWordRaw, fallback.words.lineWord.toLowerCase(), 24);

  // Stages: each on a phase the job engine knows, first booked in, last handed
  // over, no more than the limit. A list that breaks a rule is the base's.
  let stages: TradeStage[] = fallback.stages;
  if (Array.isArray(r.stages)) {
    const used = new Set<string>();
    const drafted = r.stages.slice(0, MAX_STAGES).map((s, i) => {
      const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
      const label = typeof o.label === "string" ? o.label.replace(/\s+/g, " ").trim().slice(0, 40) : "";
      const clientLabel = typeof o.clientLabel === "string" ? o.clientLabel.replace(/\s+/g, " ").trim().slice(0, 60) : label;
      let key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32) || `stage_${i + 1}`;
      for (let n = 2; used.has(key); n++) key = `${key}_${n}`;
      used.add(key);
      const phase = (STAGE_PHASES as readonly string[]).includes(String(o.phase)) ? (String(o.phase) as StagePhase) : ("" as StagePhase);
      return { key, label, clientLabel: clientLabel || label, phase };
    });
    const linkFree = drafted.every((s) => !NO_LINKS.test(s.label) && !NO_LINKS.test(s.clientLabel));
    if (linkFree && stageListProblems(drafted).length === 0) stages = drafted;
  }

  // Intake questions: the first names the item.
  let intakeFields: IntakeField[] = fallback.intakeFields;
  if (Array.isArray(r.intakeFields)) {
    const rows = r.intakeFields
      .map((f) => (f && typeof f === "object" ? (f as Record<string, unknown>) : {}))
      .filter((f) => typeof f.label === "string" && !NO_LINKS.test(String(f.label)))
      .map((f) => ({ label: String(f.label), type: String(f.type ?? "text"), required: f.required === true, keep: f.keepOnClient === true }));
    const fields = intakeFieldsFromForm(rows);
    if (fields.length > 0) intakeFields = fields;
  }

  return {
    words: {
      name,
      baseKey,
      words,
      lineWord: capitalise(lineWord),
      messages: {
        booked: cleanLine(m.booked, fallback.words.messages.booked),
        ready: cleanLine(m.ready, fallback.words.messages.ready),
      },
    },
    stages,
    intakeFields,
  };
}

/** Saved words read back, or null when there are none or they are unreadable. */
export function readTradeWords(saved: unknown): TradeWordsOverlay | null {
  if (!saved || typeof saved !== "object") return null;
  const r = saved as Record<string, unknown>;
  const w = r.words as Record<string, unknown> | undefined;
  const m = r.messages as Record<string, unknown> | undefined;
  if (typeof r.name !== "string" || !r.name.trim() || !w || !m) return null;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  if (![w.item, w.items, w.worker, w.workers].every((v) => text(v).trim())) return null;
  return {
    name: r.name,
    baseKey: typeof r.baseKey === "string" ? r.baseKey : "custom",
    words: { item: text(w.item), items: text(w.items), worker: text(w.worker), workers: text(w.workers), module: text(w.module) || "Jobs" },
    lineWord: text(r.lineWord) || "Work",
    messages: { booked: text(m.booked) || "We have your {item}.", ready: text(m.ready) || "Your {item} is ready." },
  };
}

/** The words a business typed in Settings, cleaned; null when one is unusable. */
export function tradeWordsFromForm(
  current: TradeWordsOverlay,
  form: { item: string; items: string; worker: string; workers: string; lineWord: string; booked: string; ready: string },
): TradeWordsOverlay | null {
  const words = {
    item: cleanWord(form.item, ""),
    items: cleanWord(form.items, ""),
    worker: cleanWord(form.worker, ""),
    workers: cleanWord(form.workers, ""),
    module: current.words.module,
  };
  if (!words.item || !words.items || !words.worker || !words.workers) return null;
  const lineWord = cleanWord(form.lineWord, "", 24);
  const booked = cleanLine(form.booked, "");
  const ready = cleanLine(form.ready, "");
  if (!lineWord || !booked || !ready) return null;
  return { ...current, words, lineWord: capitalise(lineWord), messages: { booked, ready } };
}
