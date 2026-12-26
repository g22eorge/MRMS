"use server";

import { listNewTrades, setNewTradeStatus } from "@/lib/trades/new-trade-server";
import { decideLearning } from "@/lib/trades/trade-learning-server";
import { isClaudeModel, modelId } from "@/lib/ai/model-name";
import { setPlatformSetting, deletePlatformSetting } from "@/lib/platform-settings";
import { registerIpn, getRegisteredIpns, ipnCallbackUrl, ipnSettingKey, isActiveIpn } from "@/lib/pesapal";
import { senderIdProblem } from "@/lib/notifications/sms-format";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { revalidatePlatformSettings } from "@/lib/platform/revalidate";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { redirect } from "next/navigation";
import { flash, flashError } from "@/lib/flash";
import { SHOP_MESSAGES, isShopMessageKey } from "@/lib/notifications/shop-messages";
import { plannedWorkWords, sendPlannedWork, setShopMessage } from "@/lib/notifications/shop-notices";
import { isTradeRelease, setTradeRelease, tradeReleases } from "@/lib/trades/release";

/**
 * Platform settings are the payment, SMS and AI credentials for every
 * organisation. Each change is recorded: who, and which settings, never the
 * values.
 */
async function auditSettings(actorUserId: string, action: "PLATFORM_SETTINGS_SAVED" | "PLATFORM_SETTING_CLEARED", names: string[]) {
  if (names.length === 0) return;
  await writeSystemAuditEvent({
    actorUserId,
    entityType: "PlatformSetting",
    entityId: names.join(","),
    action,
    summary: `${action === "PLATFORM_SETTINGS_SAVED" ? "Saved" : "Cleared"} platform setting${names.length === 1 ? "" : "s"}: ${names.join(", ")}`,
  });
}

export async function savePesapalSettingsAction(
  _prev: { ok: boolean; error?: string } | null,
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requirePlatformAdmin();

  const consumerKey = (formData.get("PESAPAL_CONSUMER_KEY") as string | null)?.trim() ?? "";
  const consumerSecret = (formData.get("PESAPAL_CONSUMER_SECRET") as string | null)?.trim() ?? "";

  try {
    if (consumerKey) await setPlatformSetting("PESAPAL_CONSUMER_KEY", consumerKey);
    if (consumerSecret) await setPlatformSetting("PESAPAL_CONSUMER_SECRET", consumerSecret);
    await auditSettings(admin.id, "PLATFORM_SETTINGS_SAVED", [consumerKey && "PESAPAL_CONSUMER_KEY", consumerSecret && "PESAPAL_CONSUMER_SECRET"].filter((n): n is string => Boolean(n)));
    revalidatePlatformSettings();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Save failed" };
  }
}

export async function clearPlatformKeyAction(
  _prev: { ok: boolean } | null,
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requirePlatformAdmin();
  const key = formData.get("key") as string | null;
  const allowed = [
    "PESAPAL_CONSUMER_KEY",
    "PESAPAL_CONSUMER_SECRET",
    // Both scoped keys, plus the legacy one so a value stored before the
    // environments were separated can still be cleared.
    "PESAPAL_IPN_ID_SANDBOX",
    "PESAPAL_IPN_ID_LIVE",
    "PESAPAL_IPN_ID",
    "AT_API_KEY",
    "AT_USERNAME",
    "AT_SENDER_ID",
  ];
  if (!key || !allowed.includes(key)) {
    return { ok: false, error: "Invalid key" };
  }
  try {
    await deletePlatformSetting(key);
    await auditSettings(admin.id, "PLATFORM_SETTING_CLEARED", [key]);
    revalidatePlatformSettings();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Delete failed" };
  }
}

// Backwards compatible export name
export const clearPesapalKeyAction = clearPlatformKeyAction;

export async function saveAtSettingsAction(
  _prev: { ok: boolean; error?: string } | null,
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requirePlatformAdmin();

  const apiKey = (formData.get("AT_API_KEY") as string | null)?.trim() ?? "";
  const username = (formData.get("AT_USERNAME") as string | null)?.trim() ?? "";
  const senderId = (formData.get("AT_SENDER_ID") as string | null)?.trim() ?? "";

  // A value of the wrong shape here is usually not a typo to be corrected later
  // — it is a credential pasted into the wrong box, and once saved it is
  // displayed, returned by the health check, and pasted onward before anyone
  // notices. So it is refused before it is written.
  //
  // Only it, though. These three fields are independent, and rejecting the
  // whole save would discard a corrected API key because the sender ID beside
  // it was wrong — trapping someone in the exact loop they were trying to
  // escape, with the credentials still broken and nothing saying why.
  const badSender = senderIdProblem(senderId);

  try {
    if (apiKey) await setPlatformSetting("AT_API_KEY", apiKey);
    if (username) await setPlatformSetting("AT_USERNAME", username);
    if (senderId && !badSender) await setPlatformSetting("AT_SENDER_ID", senderId);
    await auditSettings(admin.id, "PLATFORM_SETTINGS_SAVED", [apiKey && "AT_API_KEY", username && "AT_USERNAME", senderId && !badSender && "AT_SENDER_ID"].filter((n): n is string => Boolean(n)));
    revalidatePlatformSettings();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Save failed" };
  }

  if (badSender) {
    const saved = [apiKey && "API key", username && "username"].filter(Boolean).join(" and ");
    return {
      ok: false,
      error:
        (saved ? `Saved the ${saved}. ` : "") +
        `The sender ID was not saved — ${badSender}. Leave it blank to send from a shared shortcode. ` +
        "If you pasted an API key here by mistake, rotate that key: it has already been submitted.",
    };
  }

  return { ok: true };
}

export async function registerIpnAction(
  _prev: { ok: boolean; ipnId?: string; error?: string } | null,
  _formData: FormData,
): Promise<{ ok: boolean; ipnId?: string; error?: string }> {
  const admin = await requirePlatformAdmin();
  try {
    const ipnUrl = ipnCallbackUrl();

    // Check if already registered
    const existing = await getRegisteredIpns().catch(() => []);
    const found = existing.find((i) => i.url === ipnUrl && isActiveIpn(i.status));
    if (found) {
      await setPlatformSetting(ipnSettingKey(), found.ipn_id);
      await auditSettings(admin.id, "PLATFORM_SETTINGS_SAVED", [ipnSettingKey()]);
      revalidatePlatformSettings();
      return { ok: true, ipnId: found.ipn_id };
    }

    const ipnId = await registerIpn(ipnUrl);
    await setPlatformSetting(ipnSettingKey(), ipnId);
    await auditSettings(admin.id, "PLATFORM_SETTINGS_SAVED", [ipnSettingKey()]);
    revalidatePlatformSettings();
    return { ok: true, ipnId };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "IPN registration failed" };
  }
}

// ── Anthropic AI (platform-wide) ──────────────────────────────────────────────

export async function saveAnthropicSettingsAction(
  _prev: { ok: boolean; error?: string } | null,
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requirePlatformAdmin();

  const apiKey = (formData.get("ANTHROPIC_API_KEY") as string | null)?.trim() ?? "";
  const guideModel = modelId((formData.get("ANTHROPIC_GUIDE_MODEL") as string | null) ?? "");
  const copilotModel = modelId((formData.get("ANTHROPIC_COPILOT_MODEL") as string | null) ?? "");
  const wrong = [guideModel, copilotModel].find((name) => name && !isClaudeModel(name));
  if (wrong) return { ok: false, error: `"${wrong}" is not a Claude model name. Example: claude-haiku-5-5` };

  try {
    if (apiKey) await setPlatformSetting("ANTHROPIC_API_KEY", apiKey);
    if (guideModel) await setPlatformSetting("ANTHROPIC_GUIDE_MODEL", guideModel);
    if (copilotModel) await setPlatformSetting("ANTHROPIC_COPILOT_MODEL", copilotModel);
    await auditSettings(admin.id, "PLATFORM_SETTINGS_SAVED", [apiKey && "ANTHROPIC_API_KEY", guideModel && "ANTHROPIC_GUIDE_MODEL", copilotModel && "ANTHROPIC_COPILOT_MODEL"].filter((n): n is string => Boolean(n)));
    revalidatePlatformSettings();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Save failed" };
  }
}

export async function clearAnthropicKeyAction(
  _prev: { ok: boolean } | null,
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requirePlatformAdmin();
  const key = formData.get("key") as string | null;
  const allowed = [
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_GUIDE_MODEL",
    "ANTHROPIC_COPILOT_MODEL",
  ];
  if (!key || !allowed.includes(key)) {
    return { ok: false, error: "Invalid key" };
  }
  try {
    await deletePlatformSetting(key);
    await auditSettings(admin.id, "PLATFORM_SETTING_CLEARED", [key]);
    revalidatePlatformSettings();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Delete failed" };
  }
}

/**
 * Move a trade to Hidden, Pilot or Live (lib/trades/release). Live offers it
 * to everyone at sign up; Pilot lets only this console give it to a business.
 */
export async function setTradeReleaseAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const tradeKey = String(formData.get("trade") ?? "");
  const release = String(formData.get("release") ?? "");
  const current = (await tradeReleases()).find((t) => t.template.key === tradeKey);
  if (!current || !isTradeRelease(release)) redirect(flashError(`${PLATFORM_SETTINGS_PATH}#trades`, "That trade or setting is not known."));
  if (current.release === release) redirect(`${PLATFORM_SETTINGS_PATH}#trades`);
  await setTradeRelease(tradeKey, release);
  await writeSystemAuditEvent({
    actorUserId: admin.id,
    entityType: "PlatformSetting",
    entityId: `trade-release:${tradeKey}`,
    action: "PLATFORM_SETTINGS_SAVED",
    summary: `${current.template.name}: ${current.release} to ${release}`,
  });
  revalidatePlatformSettings();
  redirect(flash(`${PLATFORM_SETTINGS_PATH}#trades`, `${current.template.name} is now ${release}`));
}

const PLATFORM_SETTINGS_PATH = "/platform/settings";

/**
 * Put a new trade typed at sign up on the public list, or take it off
 * (lib/trades/new-trade). Businesses already using it keep their words.
 */
export async function setNewTradeStatusAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const id = String(formData.get("profile") ?? "");
  const status = String(formData.get("status") ?? "");
  const trade = (await listNewTrades()).find((t) => t.id === id);
  if (!trade || (status !== "PUBLIC" && status !== "HIDDEN")) redirect(flashError(`${PLATFORM_SETTINGS_PATH}#new-trades`, "That trade or setting is not known."));
  if (status === "PUBLIC" && !trade.stages) redirect(flashError(`${PLATFORM_SETTINGS_PATH}#new-trades`, `${trade.name} cannot be listed: its stages are not usable.`));
  await setNewTradeStatus(id, status);
  await writeSystemAuditEvent({
    actorUserId: admin.id,
    entityType: "TradeProfile",
    entityId: id,
    action: "PLATFORM_SETTINGS_SAVED",
    summary: `New trade ${trade.name}: ${trade.status === "PUBLIC" ? "public" : "hidden"} to ${status === "PUBLIC" ? "public" : "hidden"}`,
  });
  revalidatePlatformSettings();
  redirect(flash(`${PLATFORM_SETTINGS_PATH}#new-trades`, status === "PUBLIC" ? `${trade.name} is now offered at sign up` : `${trade.name} is hidden again`));
}

/**
 * Take a change businesses made to a public new trade's words into its shared
 * words, or turn it down (lib/trades/trade-learning).
 */
export async function decideTradeLearningAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const id = String(formData.get("learning") ?? "");
  const accept = String(formData.get("decision") ?? "") === "accept";
  const result = await decideLearning(id, accept);
  if (!result.ok) redirect(flashError(`${PLATFORM_SETTINGS_PATH}#new-trades`, "That change could not be taken in: it no longer fits the trade's words."));
  await writeSystemAuditEvent({
    actorUserId: admin.id,
    entityType: "TradeLearning",
    entityId: id,
    action: "PLATFORM_SETTINGS_SAVED",
    summary: `New trade ${result.name ?? ""}: change ${accept ? "taken in" : "turned down"}`,
  });
  revalidatePlatformSettings();
  redirect(flash(`${PLATFORM_SETTINGS_PATH}#new-trades`, accept ? `${result.name} words updated for the next sign up` : "Change turned down"));
}

const SHOP_MESSAGES_PLACE = `${PLATFORM_SETTINGS_PATH}#shop-messages`;

/** Switch one of Duukar's WhatsApp messages to businesses on or off. */
export async function setShopMessageAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const key = String(formData.get("message") ?? "");
  const on = formData.get("on") === "true";
  if (!isShopMessageKey(key)) redirect(flashError(SHOP_MESSAGES_PLACE, "That message is not known."));
  await setShopMessage(key, on);
  await writeSystemAuditEvent({
    actorUserId: admin.id,
    entityType: "PlatformSetting",
    entityId: `shop-whatsapp:${key}`,
    action: "PLATFORM_SETTINGS_SAVED",
    summary: `WhatsApp to businesses, ${SHOP_MESSAGES[key].label}: switched ${on ? "on" : "off"}`,
  });
  revalidatePlatformSettings();
  redirect(flash(SHOP_MESSAGES_PLACE, `${SHOP_MESSAGES[key].label} is ${on ? "on" : "off"}`));
}

/** Tell every business about planned work. */
export async function sendPlannedWorkAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const text = (name: string) => String(formData.get(name) ?? "").trim();
  const words = plannedWorkWords({ day: text("day"), from: text("from"), to: text("to") });
  if (!words.ok) redirect(flashError(SHOP_MESSAGES_PLACE, words.problem));
  const { told, failed } = await sendPlannedWork(words.values);
  const notReached = failed > 0 ? `, ${failed} not reached` : "";
  await writeSystemAuditEvent({
    actorUserId: admin.id,
    entityType: "PlatformSetting",
    entityId: "shop-whatsapp:PLANNED_WORK",
    action: "PLANNED_WORK_TOLD",
    summary: `Planned work on ${words.values.day}, ${words.values.from} to ${words.values.to}: ${told} businesses told${notReached}`,
  });
  redirect(told > 0
    ? flash(SHOP_MESSAGES_PLACE, `${told} business${told === 1 ? "" : "es"} told${notReached}`)
    : flashError(SHOP_MESSAGES_PLACE, failed > 0
      ? `WhatsApp refused the message to ${failed} business${failed === 1 ? "" : "es"}. The outbox says why.`
      : "Nobody new was told. Either everyone has heard about this work already, or no business has a number."));
}
