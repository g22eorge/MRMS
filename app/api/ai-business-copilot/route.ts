import { clientIpFrom } from "@/lib/client-ip";
import { NextRequest } from "next/server";

import { ensureDefaultAiKnowledge, formatKnowledgeContext, retrieveAiKnowledge } from "@/lib/ai-knowledge";
import { loadBusinessDetail } from "@/lib/ai/business-detail";
import { buildBusinessDataPack } from "@/lib/ai/business-metrics";
import { branchWhere } from "@/lib/branches/scope";
import { assistantDownNote, fallbackAnswer } from "@/lib/ai/copilot-fallback";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { copilotTradeBrief } from "@/lib/trades/copilot-brief";
import { askCopilot, type CopilotTurn, copilotConfigured, copilotModel, copilotTrouble } from "@/lib/ai/copilot-model";
import { getAiSettings, logAiPrompt, redactPii } from "@/lib/ai-governance";
import { recordErrorEvent, withoutAddresses } from "@/lib/error-events";
import { can } from "@/lib/permissions";
import { apiModuleDenied, getOrgModules } from "@/lib/module-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { getCurrentUserRoleOptional } from "@/lib/session";

/** Shown on the console's Errors page, so a silent assistant is found out there and not from a customer. */
async function recordNoAnswer(reason: string) {
  await recordErrorEvent(new Error(`Ask Duukar got no answer from the AI (${await copilotModel()}): ${withoutAddresses(reason)}`), {
    route: "/api/ai-business-copilot", method: "POST", kind: "ai",
  });
}

export const runtime = "nodejs";

/**
 * Questions answered by the AI per business per day. Past it the business
 * still gets the free answer from its figures, so a Duukar sign-up cannot run
 * an unbounded bill. A busy shop asks far fewer.
 */
const AI_ANSWERS_PER_BUSINESS_PER_DAY = 150;


/** The last three questions and answers, as the page sends them back: cut to size and cleaned like the question. */
function earlierTurns(value: unknown): CopilotTurn[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-3).flatMap((turn) => {
    const { question, answer } = (turn ?? {}) as Record<string, unknown>;
    if (typeof question !== "string" || typeof answer !== "string" || !question.trim() || !answer.trim()) return [];
    return [{ question: redactPii(question.trim().slice(0, 1200)), answer: redactPii(answer.trim().slice(0, 3000)) }];
  });
}

export async function POST(request: NextRequest) {
  // One address can be a whole office, or many phones on one mobile network,
  // so this limit is loose and the real one is per person, below.
  const ip = clientIpFrom(request.headers);
  const rl = await checkRateLimit(`ai-business-copilot:${ip}`, { limit: 60, windowMs: 60_000 });
  if (!rl.allowed) return new Response("You are asking too fast. Wait a moment and ask again.", { status: 429 });

  const { user } = await getCurrentUserRoleOptional();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const perPerson = await checkRateLimit(`ai-business-copilot:user:${user.id}`, { limit: 10, windowMs: 60_000 });
  if (!perPerson.allowed) return new Response("You are asking too fast. Wait a moment and ask again.", { status: 429 });
  if (!can.viewAccountsSummary(user)) return new Response("Forbidden", { status: 403 });
  if (!user.orgId) return new Response("Forbidden", { status: 403 });
  // Its page sits under Reports, so the switch covers the assistant too (finding 88).
  const moduleDenied = await apiModuleDenied(user.orgId, "REPORTS");
  if (moduleDenied) return moduleDenied;
  const settings = await getAiSettings(user.orgId);
  if (!settings.aiEnabled || !settings.insightsEnabled) return new Response("Ask Duukar is switched off for this business.", { status: 403 });

  let body: { question?: string; history?: unknown };
  try {
    body = await request.json();
  } catch {
    return new Response("That question could not be read. Type it again.", { status: 400 });
  }

  const question = redactPii(body.question?.trim() ?? "");
  if (!question) return new Response("Type a question first.", { status: 400 });
  if (question.length > 1200) return new Response("That question is too long. Keep it under 1,200 characters.", { status: 400 });

  // ADR-012: the figures the assistant is given cover a limited person's branch only.
  const now = new Date();
  const figures = await buildBusinessDataPack(user.orgId, now, branchWhere(user));
  const details = await loadBusinessDetail({
    orgId: user.orgId, baseCurrency: figures.currency, now, branchId: branchWhere(user).branchId, modules: await getOrgModules(user.orgId),
    salaries: can.viewSalaries(user),
  });
  const dataPack = { ...figures, details };
  await ensureDefaultAiKnowledge();
  const knowledgeContext = formatKnowledgeContext(await retrieveAiKnowledge(question, user.orgId, 4));

  // The rules-based answer is always available and costs nothing. It is the
  // answer when the model is not configured, and the answer when it fails —
  // so this feature degrades to something useful rather than to an error.
  const configured = await copilotConfigured();
  if (!configured) {
    await logAiPrompt({ orgId: user.orgId, userId: user.id, feature: "AI_BUSINESS_COPILOT", question, contextSummary: knowledgeContext, mode: "fallback" });
    return new Response(fallbackAnswer(question, dataPack, details), {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-ai-mode": "fallback" },
    });
  }

  // Counted only once the AI would be asked: the free answer costs nothing.
  const today = await checkRateLimit(`ai-business-copilot:org-day:${user.orgId}`, {
    limit: AI_ANSWERS_PER_BUSINESS_PER_DAY, windowMs: 86_400_000,
  });
  if (!today.allowed) {
    await logAiPrompt({ orgId: user.orgId, userId: user.id, feature: "AI_BUSINESS_COPILOT", question, contextSummary: knowledgeContext, mode: "fallback" });
    return new Response(`${assistantDownNote("limit")}\n\n${fallbackAnswer(question, dataPack, details)}`, {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-ai-mode": "fallback" },
    });
  }

  try {
    await logAiPrompt({
      orgId: user.orgId, userId: user.id, feature: "AI_BUSINESS_COPILOT",
      model: await copilotModel(), question, contextSummary: knowledgeContext, mode: "anthropic",
    });

    // A business with a trade is described in its own words (lib/trades).
    const orgTrade = await loadOrgTrade(user.orgId).catch(() => null);
    const tradeBrief = orgTrade ? copilotTradeBrief(orgTrade.template, orgTrade.stages) : "";
    const result = await askCopilot({ question, dataPack, history: earlierTurns(body.history), orgKnowledge: knowledgeContext, tradeBrief });
    if (!result) {
      // No usable answer — the rules know the same numbers.
      await recordNoAnswer("it replied with nothing");
      return new Response(`${assistantDownNote("down")}\n\n${fallbackAnswer(question, dataPack, details)}`, {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-ai-mode": "fallback" },
      });
    }

    // A cache read of zero across repeated questions means the stable prefix is
    // being invalidated by something, which is worth noticing before the bill.
    const u = result.usage;
    const model = await copilotModel();
    console.info(
      `[ai-copilot] ${model} in=${u.input} out=${u.output} cacheRead=${u.cacheRead} cacheWrite=${u.cacheWrite}`,
    );

    return new Response(result.text, {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-ai-mode": "anthropic" },
    });
  } catch (error) {
    console.error("[ai-copilot] error:", error instanceof Error ? error.message : String(error));
    await recordNoAnswer(error instanceof Error ? error.message : String(error));
    return new Response(`${assistantDownNote(copilotTrouble(error))}\n\n${fallbackAnswer(question, dataPack, details)}`, {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-ai-mode": "fallback" },
    });
  }
}
