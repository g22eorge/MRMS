import type { CommunicationTemplate, OutboundMessageChannel } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { DEFAULT_TRADE_KEY } from "@/lib/trades/templates";
import { TRADE_META_LANGUAGE, tradeMetaParams, tradeMetaTemplateFor } from "@/lib/notifications/trade-meta-templates";

/**
 * The blanks in a message, each once, in the order they first stand in it.
 * That order is Meta's {{1}}, {{2}} and so on: they were sorted by name here,
 * so a WhatsApp message saved in Settings sent its words in the wrong blanks.
 */
export function extractTemplateVariables(text: string): string[] {
  const set = new Set<string>();
  const re = /\{([a-zA-Z0-9_]+)\}/g;
  for (const match of text.matchAll(re)) {
    const key = match[1];
    if (key) set.add(key);
  }
  return [...set];
}

/**
 * The order to keep when a message is edited: the stored one while it still
 * names the same blanks, since a message can be approved at Meta with its
 * blanks in another order than its text here.
 */
export function keepVariableOrder(stored: string | null | undefined, found: string[]): string[] {
  try {
    const before: unknown = JSON.parse(stored ?? "[]");
    if (Array.isArray(before) && before.length === found.length && found.every((name) => before.includes(name))) return before.map(String);
  } catch {
    // Not a list: take the order in the text.
  }
  return found;
}

export function renderTemplateText(text: string, variables: Record<string, string | number | null | undefined>): string {
  return text.replaceAll(/\{([a-zA-Z0-9_]+)\}/g, (full, key: string) => {
    const raw = variables[key];
    if (raw === null || raw === undefined) return full;
    return String(raw);
  });
}

/**
 * Whether a business in a trade has its trade's WhatsApp templates approved by
 * Meta (lib/notifications/trade-meta-templates), so its messages can go
 * outside WhatsApp's 24 hour window.
 */
async function tradeTemplatesApproved(orgId: string): Promise<boolean> {
  if (!orgId) return false;
  const org = await prisma.organization
    .findUnique({ where: { id: orgId }, select: { tradeKey: true, tradeWhatsAppTemplates: true } })
    .catch(() => null);
  return Boolean(org?.tradeKey && org.tradeKey !== DEFAULT_TRADE_KEY && org.tradeWhatsAppTemplates);
}

/** Whether the business works in a trade other than repair (lib/trades). */
async function speaksAnotherTrade(orgId: string): Promise<boolean> {
  if (!orgId) return false;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { tradeKey: true } });
  return Boolean(org?.tradeKey && org.tradeKey !== DEFAULT_TRADE_KEY);
}

export async function getCommunicationTemplate(
  orgId: string,
  key: string,
  channel: OutboundMessageChannel,
): Promise<CommunicationTemplate | null> {
  try {
    // Prefer org-scoped templates; fall back to global defaults (orgId = null).
    const own = await prisma.communicationTemplate.findFirst({ where: { orgId, key, channel } });
    if (own) return own;
    // The global defaults are written for repair ("we have your device"). A
    // business in another trade (lib/trades) gets its built-in text, which
    // speaks its trade, unless it wrote its own template above.
    if (await speaksAnotherTrade(orgId)) return null;
    return await prisma.communicationTemplate.findFirst({ where: { orgId: null, key, channel } });
  } catch (error) {
    // A failed lookup must not stop the message: the caller's built-in text
    // is used instead. Logged, so a real fault is not mistaken for "no template".
    console.error("[templates] template lookup failed; using the built-in text", { orgId, key, channel, error });
    return null;
  }
}

export async function renderCommunicationTemplate(input: {
  orgId: string;
  key: string;
  channel: OutboundMessageChannel;
  variables: Record<string, string | number | null | undefined>;
  fallback?: { subject?: string; body: string };
}): Promise<{
  subject?: string;
  body: string;
  usedTemplate: boolean;
  metaTemplateName: string | null;
  metaLanguageCode: string;
  metaParamValues: string[];
}> {
  const template = await getCommunicationTemplate(input.orgId, input.key, input.channel);
  if (!template || !template.isActive) {
    // A business in a trade writes in its own words; once its trade templates
    // are approved by Meta, the message also carries the matching one, so it
    // goes outside the 24 hour window too.
    const trade = input.channel === "WHATSAPP" ? tradeMetaTemplateFor(input.key) : null;
    if (trade && (await tradeTemplatesApproved(input.orgId))) {
      return {
        subject: input.fallback?.subject,
        body: input.fallback?.body ?? "",
        usedTemplate: false,
        metaTemplateName: trade.name,
        metaLanguageCode: TRADE_META_LANGUAGE,
        metaParamValues: tradeMetaParams(trade, input.variables),
      };
    }
    return {
      subject: input.fallback?.subject,
      body: input.fallback?.body ?? "",
      usedTemplate: false,
      metaTemplateName: null,
      metaLanguageCode: "en",
      metaParamValues: [],
    };
  }

  const subject = template.subject ? renderTemplateText(template.subject, input.variables) : undefined;
  const body = renderTemplateText(template.body, input.variables);

  // Extract param values in the order declared in the template's `variables` JSON array.
  // This order must match the {{1}}, {{2}}… positions in the approved Meta template.
  let metaParamValues: string[] = [];
  if (template.metaTemplateName) {
    let varOrder: string[] = [];
    try {
      const parsed = JSON.parse(template.variables ?? "[]");
      if (Array.isArray(parsed)) varOrder = parsed.map(String);
    } catch {
      varOrder = [];
    }
    // Meta refuses a template whose field is empty, so a link that is off
    // for this business or this status (no rating link mid-repair) is sent
    // as a dash rather than failing the whole message (finding 70).
    metaParamValues = varOrder.map((k) => {
      const v = input.variables[k];
      const text = v == null ? "" : String(v).trim();
      return text === "" ? "-" : text;
    });
  }

  return {
    subject,
    body,
    usedTemplate: true,
    metaTemplateName: template.metaTemplateName ?? null,
    metaLanguageCode: template.metaLanguageCode ?? "en",
    metaParamValues,
  };
}

/** A message as its Meta approved wording, ready to spread into sendMessage. */
export type ApprovedWording = { body: string; metaTemplateName: string; metaTemplateLanguage: string; metaTemplateVars: string | null };

/**
 * The business's own approved WhatsApp wording for this message, or null
 * while it has none switched on: the caller then sends its plain text, which
 * reaches only a client who wrote in the last 24 hours.
 */
export async function approvedWording(orgId: string, key: string, variables: Record<string, string | number | null | undefined>): Promise<ApprovedWording | null> {
  const rendered = await renderCommunicationTemplate({ orgId, key, channel: "WHATSAPP", variables });
  if (!rendered.usedTemplate || !rendered.metaTemplateName) return null;
  return {
    body: rendered.body,
    metaTemplateName: rendered.metaTemplateName,
    metaTemplateLanguage: rendered.metaLanguageCode,
    metaTemplateVars: rendered.metaParamValues.length > 0 ? JSON.stringify(rendered.metaParamValues) : null,
  };
}
