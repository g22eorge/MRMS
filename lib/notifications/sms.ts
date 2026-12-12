import { checkSmsQuota, incrementSmsUsage } from "@/lib/notifications/sms-quota";
import { EIS_ORG_ID } from "@/lib/org";
import { normalizeUgPhone } from "@/lib/phone";
import { SMS_UNREACHABLE, atApiBase, atStatusAccepted, atStatusExplanation, smsRequestFailure } from "@/lib/notifications/sms-format";
import { getAtApiKey, getAtUsername, getAtSenderId } from "@/lib/platform-settings";

export interface AtSmsConfig {
  apiKey: string;
  username: string;
  senderId?: string;
}

/**
 * Async because the platform-settings tier is a database read.
 *
 * It used to consult only the per-org row and process.env, while the platform
 * settings form wrote the credentials to the database — so a key entered there
 * was stored, displayed as configured, and never used to send anything.
 */
/**
 * Whether a string can be an Africa's Talking sender ID at all.
 *
 * Alphanumeric, eleven characters at most. Shared by the settings form, which
 * refuses to store anything else, and the health check, which reports a stored
 * value that should never have got in. Both matter: validating only at the
 * point of entry leaves existing bad values invisible, and validating only in
 * the check lets new ones be created.
 */
export * from "@/lib/notifications/sms-format";

export async function getAtConfig(
  orgCfg?: { atApiKey?: string | null; atUsername?: string | null; atSenderId?: string | null } | null,
  orgId?: string,
): Promise<AtSmsConfig | null> {
  // A tenant's own credentials still win: their sender ID, their bill.
  if (orgCfg?.atApiKey && orgCfg?.atUsername) {
    return {
      apiKey: orgCfg.atApiKey,
      username: orgCfg.atUsername,
      senderId: orgCfg.atSenderId ?? undefined,
    };
  }

  const [apiKey, username, senderId] = await Promise.all([
    getAtApiKey(),
    getAtUsername(),
    getAtSenderId(),
  ]);
  if (!apiKey || !username) return null;
  // Org's registered sender ID takes priority over the platform default
  return { apiKey, username, senderId: orgCfg?.atSenderId ?? sharedSenderId(orgId, senderId) };
}

/**
 * The platform's sender ID, as far as one business may use it. An ID that
 * names Eagle Info is Eagle Info's: a text from another business is sent
 * without it rather than under that name.
 */
export function sharedSenderId(orgId: string | undefined, senderId: string | null): string | undefined {
  if (orgId && orgId !== EIS_ORG_ID && /eagle/i.test(senderId ?? "")) return undefined;
  return senderId ?? undefined;
}

export async function smsIsConfigured(
  orgCfg?: { atApiKey?: string | null; atUsername?: string | null } | null,
): Promise<boolean> {
  return Boolean(await getAtConfig(orgCfg));
}

export async function sendSms(
  phone: string,
  message: string,
  cfg?: AtSmsConfig | null,
  orgId?: string,
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  // Quota check
  if (orgId) {
    const quota = await checkSmsQuota(orgId);
    if (!quota.allowed) {
      console.warn(`[SMS] Quota exceeded for org ${orgId}: ${quota.used}/${quota.limit}`);
      return { success: false, error: `SMS quota exceeded (${quota.used}/${quota.limit} used this month)` };
    }
  }

  const config = cfg ?? (await getAtConfig(null, orgId));
  if (!config) return { success: false, error: "SMS is not set up" };

  const to = normalizeUgPhone(phone, { format: "e164" });
  if (!to) return { success: false, error: "This phone number is not valid" };
  const params = new URLSearchParams({ username: config.username, to, message });
  if (config.senderId) params.set("from", config.senderId);

  try {
    const res = await fetch(`${atApiBase(config.username)}/version1/messaging`, {
      method: "POST",
      headers: {
        apiKey: config.apiKey,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });

    if (!res.ok) {
      const text = await res.text();
      console.error("[SMS] provider refused the request:", res.status, text.slice(0, 200));
      return { success: false, error: smsRequestFailure(res.status) };
    }

    const data = await res.json();
    const recipient = data?.SMSMessageData?.Recipients?.[0];
    // 100 Processed, 101 Sent and 102 Queued are all acceptances. Only 101 used
    // to count, so a queued message — which is the default, enqueue being 1 —
    // was recorded as a failure though it had been accepted and would deliver.
    if (atStatusAccepted(recipient?.statusCode)) {
      if (orgId) void incrementSmsUsage(orgId);
      return { success: true, messageId: String(recipient.messageId) };
    }
    return {
      success: false,
      error: atStatusExplanation(recipient?.statusCode, recipient?.status),
    };
  } catch (err) {
    console.error("[SMS] could not reach the provider:", err);
    return { success: false, error: SMS_UNREACHABLE };
  }
}
