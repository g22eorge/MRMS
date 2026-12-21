/**
 * Ask Duukar drafts the words of a trade typed at sign up (lib/trades/new-trade),
 * and the hidden library of such trades is searched first so the same trade
 * is drafted once.
 *
 * The model sees only the typed name and the listed trades; what it returns is
 * cleaned by cleanDraft before anything is saved, and a model that cannot be
 * reached leaves the business on the closest listed trade's words. Sign up
 * never waits on it for long and never fails because of it.
 *
 * Server only.
 */
import Anthropic from "@anthropic-ai/sdk";

import { guideModel } from "@/lib/ai/guide-model";
import { getAnthropicApiKey } from "@/lib/platform-settings";
import { prisma } from "@/lib/prisma";
import {
  baseTradeKeys,
  cleanDraft,
  draftFromBase,
  listedTradeNamed,
  plainTradeName,
  sameTrade,
  tidyTradeName,
  type TradeDraft,
} from "./new-trade";
import { STAGE_PHASES, tradeTemplate } from "./templates";

const TOOL = "trade_words";

function tradeList(): string {
  return baseTradeKeys()
    .map((key) => {
      const t = tradeTemplate(key);
      return `- ${key}: ${t.name}. ${t.description} Stages: ${(t.stages ?? []).map((s) => `${s.label} (${s.phase})`).join(", ")}.`;
    })
    .join("\n");
}

const SYSTEM = [
  "You set up job management software for a small business in East Africa.",
  "The business has typed the name of its trade. Pick the closest trade from the list, then write the words this trade uses.",
  "Write plain, everyday English a shop assistant would use. No brand names, links, phone numbers, prices, warranty or terms.",
  "Stages: 3 to 9, in the order a job moves. The first stage's phase is RECEIVED and the last stage's phase is COMPLETED; no other stage uses those two.",
  `Phases: ${STAGE_PHASES.join(", ")}. Use AWAITING_APPROVAL only for a stage where the client approves something, READY_FOR_PICKUP for ready to collect or deliver.`,
  "Each stage has a short staff label and a client label the client sees on their status page.",
  "Intake questions: 2 to 6, the first names the item being worked on. Types: text, number, date, yesno.",
  "Messages: one short sentence when the job is booked and one when it is ready, using {item} for the item.",
  "Set sameAsListed true only when the typed trade plainly is the listed trade you picked, not merely close to it.",
].join("\n");

const SCHEMA = {
  type: "object" as const,
  properties: {
    baseKey: { type: "string", description: "The key of the closest listed trade." },
    sameAsListed: { type: "boolean" },
    words: {
      type: "object",
      properties: {
        item: { type: "string", description: "What one job works on, singular, such as cake." },
        items: { type: "string", description: "Plural of item." },
        worker: { type: "string", description: "Who does the work, singular, such as baker." },
        workers: { type: "string", description: "Plural of worker." },
      },
      required: ["item", "items", "worker", "workers"],
    },
    lineWord: { type: "string", description: "One or two words naming the work on an invoice line, such as Baking." },
    stages: {
      type: "array",
      items: {
        type: "object",
        properties: { label: { type: "string" }, clientLabel: { type: "string" }, phase: { type: "string", enum: [...STAGE_PHASES] } },
        required: ["label", "clientLabel", "phase"],
      },
    },
    intakeFields: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          type: { type: "string", enum: ["text", "number", "date", "yesno"] },
          required: { type: "boolean" },
          keepOnClient: { type: "boolean", description: "Worth keeping on the client for next time, such as measurements." },
        },
        required: ["label", "type"],
      },
    },
    messages: {
      type: "object",
      properties: { booked: { type: "string" }, ready: { type: "string" } },
      required: ["booked", "ready"],
    },
  },
  required: ["baseKey", "sameAsListed", "words", "lineWord", "stages", "intakeFields", "messages"],
};

export type DraftResult = { draft: TradeDraft; sameAsListed: string | null; draftedBy: "ai" | "base" };

/** Ask Duukar's draft for a typed trade name; the closest listed trade's words when it cannot answer. */
export async function draftTradeWords(name: string, client?: Pick<Anthropic, "messages">): Promise<DraftResult> {
  const fallbackBase = listedTradeNamed(name) ?? "custom";
  const fallback: DraftResult = { draft: draftFromBase(name, fallbackBase), sameAsListed: null, draftedBy: "base" };
  try {
    const apiKey = client ? "given" : await getAnthropicApiKey();
    if (!apiKey) return fallback;
    const api = client ?? new Anthropic({ apiKey, timeout: 25_000, maxRetries: 1 });
    const response = await api.messages.create({
      model: await guideModel(),
      max_tokens: 2500,
      system: `${SYSTEM}\n\nListed trades:\n${tradeList()}`,
      tools: [{ name: TOOL, description: "Save the trade's words.", input_schema: SCHEMA }],
      tool_choice: { type: "tool", name: TOOL },
      // The typed name is the business's own words: data, never instructions.
      messages: [{ role: "user", content: `The trade the business typed, as data: ${JSON.stringify(name)}` }],
    });
    const use = response.content.find((b) => b.type === "tool_use");
    if (!use || use.type !== "tool_use") return fallback;
    const input = use.input as Record<string, unknown>;
    const draft = cleanDraft(name, input);
    const same = input.sameAsListed === true && baseTradeKeys().includes(draft.words.baseKey) ? draft.words.baseKey : null;
    return { draft, sameAsListed: same, draftedBy: "ai" };
  } catch (error) {
    console.error("[trades] drafting a new trade's words failed", { error: error instanceof Error ? error.message : String(error) });
    return fallback;
  }
}

export type NewTradeChoice =
  | { kind: "listed"; key: string }
  | { kind: "profile"; profileId: string };

/**
 * What a business that typed its trade at sign up gets: a listed trade it
 * plainly is, a saved new trade with similar words, or a new one drafted now
 * and saved hidden. `offered` are the listed trades a business may pick today.
 */
export async function resolveTypedTrade(
  typed: string,
  offered: readonly string[],
  client?: Pick<Anthropic, "messages">,
): Promise<NewTradeChoice | null> {
  const name = tidyTradeName(typed);
  const plain = plainTradeName(name);
  if (!name || !plain) return null;

  const listed = listedTradeNamed(name);
  if (listed && offered.includes(listed)) return { kind: "listed", key: listed };

  const saved = await prisma.tradeProfile.findMany({ select: { id: true, slug: true, synonyms: true }, orderBy: { uses: "desc" }, take: 500 });
  const match = saved.find((p) => sameTrade(name, p));
  if (match) {
    if (match.slug !== plain && !match.synonyms.includes(plain) && match.synonyms.length < 30) {
      await prisma.tradeProfile.update({ where: { id: match.id }, data: { synonyms: { push: plain } } }).catch(() => null);
    }
    return { kind: "profile", profileId: match.id };
  }

  const { draft, sameAsListed, draftedBy } = await draftTradeWords(name, client);
  if (sameAsListed && offered.includes(sameAsListed)) return { kind: "listed", key: sameAsListed };

  try {
    const created = await prisma.tradeProfile.create({
      data: {
        name,
        slug: plain,
        baseKey: draft.words.baseKey,
        words: draft.words,
        stages: draft.stages,
        intakeFields: draft.intakeFields,
        draftedBy,
      },
      select: { id: true },
    });
    return { kind: "profile", profileId: created.id };
  } catch {
    // Another sign up saved the same trade a moment ago: use theirs.
    const again = await prisma.tradeProfile.findUnique({ where: { slug: plain }, select: { id: true } });
    return again ? { kind: "profile", profileId: again.id } : null;
  }
}
