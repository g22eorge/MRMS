"use server";

import { DEFAULT_TRADE_KEY } from "@/lib/trades/templates";
import { revalidateCommunicationsWhatsapp } from "@/lib/communications/revalidate";
import { connectWhatsAppNumber, getWhatsAppConfigForOrg } from "@/lib/notifications/whatsapp";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { SHORT_UPDATE_KINDS, offersShortUpdates } from "@/lib/notifications/short-updates";
import { whatsAppTestMessage } from "@/lib/notifications/whatsapp-test-message";
import { getOrgWhatsAppConfig, saveOrgWhatsAppConfig, deleteOrgWhatsAppConfig } from "@/lib/org-whatsapp-config";
import { prisma } from "@/lib/prisma";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireOrgSession } from "@/lib/org-context";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { recordAudit } from "@/lib/audit/record";

export type SendTestResult =
  | { ok: true; messageId: string; to: string; from: string }
  | { ok: false; error: string };

export async function sendTestWhatsAppAction(
  _prev: SendTestResult | null,
  formData: FormData
): Promise<SendTestResult> {
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") return { ok: false, error: "Forbidden" };
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const whatsappCfg = await getWhatsAppConfigForOrg(orgId);
  if (!whatsappCfg) return { ok: false, error: "WhatsApp is not configured for your organisation." };

  const to = (formData.get("to") as string | null)?.trim() ?? "";
  if (!to) return { ok: false, error: "Recipient number is required." };

  // A test is not retried: a failure is closed DEAD rather than left for the
  // retry sweep to send later, when nobody is watching for it.
  const result = await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to,
    ...(await whatsAppTestMessage(orgId, user.name)),
    type: "ADMIN_TEST",
    provider: "meta",
    onFailure: "dead",
  });

  revalidateCommunicationsWhatsapp();

  if (result.status !== "SENT") return { ok: false, error: result.error ?? "Send failed." };
  const row = await prisma.outboundMessage.findUnique({ where: { id: result.outboxId }, select: { providerMessageId: true } });
  return { ok: true, messageId: row?.providerMessageId ?? "", to, from: whatsappCfg.businessNumber };
}

export type ConnectNumberResult = { ok: true; replies: boolean } | { ok: false; error: string };

/**
 * Register the business's number with Meta and bring its replies here. The
 * administrator types the PIN; it is passed on once, never stored or logged.
 */
export async function connectWhatsAppNumberAction(_prev: ConnectNumberResult | null, formData: FormData): Promise<ConnectNumberResult> {
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") return { ok: false, error: "Forbidden" };
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const pin = String(formData.get("pin") ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(pin)) return { ok: false, error: "The PIN is 6 digits." };
  const config = await getWhatsAppConfigForOrg(orgId);
  if (!config) return { ok: false, error: "Save the connection details first." };

  const result = await connectWhatsAppNumber(config, pin);
  if (!result.ok) {
    const hint =
      result.errorCode === "133005" ? " This is not the PIN set for the number. Change it in WhatsApp Manager, Phone numbers, Two-step verification." :
      result.errorCode === "133016" ? " Meta allows only a few tries. Try again later." :
      "";
    return { ok: false, error: `${result.error}${hint}` };
  }
  await recordAudit({
    orgId,
    actorUserId: user.id,
    entityType: "OrgWhatsAppConfig",
    entityId: orgId,
    action: "WHATSAPP_NUMBER_CONNECTED",
    summary: `WhatsApp number ${config.businessNumber} connected with Meta`,
  });
  revalidateCommunicationsWhatsapp();
  return { ok: true, replies: result.replies };
}

export async function saveWhatsAppConfigAction(
  _prev: { ok: boolean; error?: string } | null,
  formData: FormData
): Promise<{ ok: boolean; error?: string }> {
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") return { ok: false, error: "Forbidden" };
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const businessNumber = (formData.get("businessNumber") as string | null)?.trim() ?? "";
  const phoneNumberId = (formData.get("phoneNumberId") as string | null)?.trim() ?? "";
  const accessTokenInput = (formData.get("accessToken") as string | null)?.trim() ?? "";
  const businessAccountId = (formData.get("businessAccountId") as string | null)?.trim() ?? "";

  if (!businessNumber || !phoneNumberId) {
    return { ok: false, error: "Business Number and Phone Number ID are required." };
  }

  // If access token was left blank (update case), keep existing
  let accessToken = accessTokenInput;
  if (!accessToken) {
    const existing = await getOrgWhatsAppConfig(orgId);
    if (!existing?.accessToken) return { ok: false, error: "Access Token is required." };
    accessToken = existing.accessToken;
  }

  try {
    const existing = await getOrgWhatsAppConfig(orgId);
    await saveOrgWhatsAppConfig(orgId, {
      businessNumber,
      phoneNumberId,
      accessToken,
      businessAccountId,
      provider: "meta",
      atApiKey: existing?.atApiKey ?? null,
      atUsername: existing?.atUsername ?? null,
      atSenderId: existing?.atSenderId ?? null,
      smsFallback: existing?.smsFallback ?? false,
    });
    // Which number sends, and whether the token was replaced; never the token.
    const tokenReplaced = accessTokenInput.length > 0;
    await recordAudit({
      orgId,
      actorUserId: user.id,
      entityType: "OrgWhatsAppConfig",
      entityId: orgId,
      action: "WHATSAPP_SETTINGS_SAVED",
      summary: `WhatsApp settings saved for ${businessNumber}${tokenReplaced ? " (new token)" : ""}`,
      before: { businessNumber: existing?.businessNumber ?? null, phoneNumberId: existing?.phoneNumberId ?? null },
      after: { businessNumber, phoneNumberId },
    });
    revalidateCommunicationsWhatsapp();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Save failed" };
  }
}

export async function deleteWhatsAppConfigAction(): Promise<{ ok: boolean; error?: string }> {
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") return { ok: false, error: "Forbidden" };
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  try {
    await deleteOrgWhatsAppConfig(orgId);
    await recordAudit({
      orgId,
      actorUserId: user.id,
      entityType: "OrgWhatsAppConfig",
      entityId: orgId,
      action: "WHATSAPP_SETTINGS_REMOVED",
      summary: "WhatsApp and SMS settings removed",
    });
    revalidateCommunicationsWhatsapp();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Delete failed" };
  }
}

export async function saveATConfigAction(
  _prev: { ok: boolean; error?: string } | null,
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") return { ok: false, error: "Forbidden" };
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const smsFallback = formData.get("smsFallback") === "on";
  const existing = await getOrgWhatsAppConfig(orgId);

  try {
    await saveOrgWhatsAppConfig(orgId, {
      businessNumber: existing?.businessNumber ?? "",
      phoneNumberId: existing?.phoneNumberId ?? "",
      accessToken: existing?.accessToken ?? "",
      businessAccountId: existing?.businessAccountId ?? "",
      provider: existing?.provider ?? "meta",
      atApiKey: existing?.atApiKey ?? null,
      atUsername: existing?.atUsername ?? null,
      atSenderId: existing?.atSenderId ?? null,
      smsFallback,
    });
    await recordAudit({
      orgId,
      actorUserId: user.id,
      entityType: "OrgWhatsAppConfig",
      entityId: orgId,
      action: "SMS_SETTINGS_SAVED",
      summary: `SMS fallback switched ${smsFallback ? "on" : "off"}`,
      before: { smsFallback: existing?.smsFallback ?? false },
      after: { smsFallback },
    });
    revalidateCommunicationsWhatsapp();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Save failed" };
  }
}

/**
 * Whether clients get WhatsApp updates when their job changes status or a
 * quote needs their approval (ADR-007). An org setting, ADMIN only.
 */
export async function setClientStatusWhatsAppAction(
  _prev: { ok: boolean; error?: string } | null,
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") return { ok: false, error: "Forbidden" };
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const enabled = formData.get("clientStatusWhatsApp") === "on";
  const before = await prisma.organization.findUnique({ where: { id: orgId }, select: { clientStatusWhatsApp: true, clientUpdateKinds: true, tradeKey: true } });
  // Which ones: only those a client needs, each with its own tick, or every stage.
  const kinds = offersShortUpdates(before?.tradeKey)
    ? { only: formData.get("onlyNeeded") === "on", ...Object.fromEntries(SHORT_UPDATE_KINDS.map((k) => [k.key, formData.get(`kind_${k.key}`) === "on"])) }
    : undefined;
  await prisma.organization.update({ where: { id: orgId }, data: { clientStatusWhatsApp: enabled, ...(kinds ? { clientUpdateKinds: kinds } : {}) } });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "Organization",
    entityId: orgId,
    action: "CLIENT_STATUS_WHATSAPP_SET",
    summary: enabled ? "Client WhatsApp status updates turned on" : "Client WhatsApp status updates turned off",
    before: { clientStatusWhatsApp: before?.clientStatusWhatsApp ?? null, clientUpdateKinds: before?.clientUpdateKinds ?? null },
    after: { clientStatusWhatsApp: enabled, clientUpdateKinds: kinds ?? before?.clientUpdateKinds ?? null },
  }).catch(() => null);

  revalidateCommunicationsWhatsapp();
  return { ok: true };
}

/**
 * The Meta-approved template campaigns use for people who have not written
 * in the last 24 hours, when WhatsApp refuses free text. ADMIN only.
 */
export async function setCampaignTemplateAction(
  _prev: { ok: boolean; error?: string } | null,
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") return { ok: false, error: "Forbidden" };
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const name = String(formData.get("campaignWhatsAppTemplate") ?? "").trim();
  const language = String(formData.get("campaignWhatsAppTemplateLanguage") ?? "").trim();
  // Meta names templates in lower case letters, digits and underscores.
  if (name && !/^[a-z0-9_]{1,512}$/.test(name)) {
    return { ok: false, error: "A template name uses lower case letters, digits and underscores only, as Meta shows it." };
  }
  if (language && !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(language)) {
    return { ok: false, error: "Write the language as Meta shows it, for example en or en_US." };
  }

  const before = await prisma.organization.findUnique({ where: { id: orgId }, select: { campaignWhatsAppTemplate: true, campaignWhatsAppTemplateLanguage: true } });
  const after = { campaignWhatsAppTemplate: name || null, campaignWhatsAppTemplateLanguage: name ? language || "en" : null };
  await prisma.organization.update({ where: { id: orgId }, data: after });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "Organization",
    entityId: orgId,
    action: "CAMPAIGN_WHATSAPP_TEMPLATE_SET",
    summary: name ? `Campaign WhatsApp template set to ${name}` : "Campaign WhatsApp template removed",
    before: before ?? {},
    after,
  }).catch(() => null);

  revalidateCommunicationsWhatsapp();
  return { ok: true };
}

/**
 * Marks the trade's WhatsApp templates (lib/notifications/trade-meta-templates)
 * as approved by Meta in this business's account, so its client messages
 * carry them. ADMIN only, and only for a business in a trade.
 */
export async function setTradeTemplatesAction(
  _prev: { ok: boolean; error?: string } | null,
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") return { ok: false, error: "Forbidden" };
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const approved = formData.get("tradeWhatsAppTemplates") === "on";
  const before = await prisma.organization.findUnique({ where: { id: orgId }, select: { tradeKey: true, tradeWhatsAppTemplates: true } });
  if (!before?.tradeKey || before.tradeKey === DEFAULT_TRADE_KEY) return { ok: false, error: "Only a business in a trade uses these messages." };
  await prisma.organization.update({ where: { id: orgId }, data: { tradeWhatsAppTemplates: approved } });
  await writeSystemAuditEvent({
    orgId,
    actorUserId: user.id,
    entityType: "Organization",
    entityId: orgId,
    action: "TRADE_WHATSAPP_TEMPLATES_SET",
    summary: approved ? "Trade WhatsApp templates marked approved" : "Trade WhatsApp templates marked not approved",
    before: { tradeWhatsAppTemplates: before.tradeWhatsAppTemplates },
    after: { tradeWhatsAppTemplates: approved },
  }).catch(() => null);

  revalidateCommunicationsWhatsapp();
  return { ok: true };
}
