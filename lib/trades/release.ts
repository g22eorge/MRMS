/**
 * Whether each trade can be picked yet: Hidden, Pilot or Live.
 *
 * - Hidden: built, but nobody can pick it.
 * - Pilot: only the platform console can give it to a business, which is how a
 *   pilot shop gets one before everyone else.
 * - Live: offered to everyone at sign up and in Settings.
 *
 * The setting lives in PlatformSetting under "trade-release:<key>", so a
 * platform administrator moves a trade along without a deploy. Repair is
 * always Live. Every other trade is Hidden until someone says otherwise.
 *
 * Server only: reads the database.
 */
import { getPlatformSettings, setPlatformSetting } from "@/lib/platform-settings";
import { DEFAULT_TRADE_KEY, TRADE_TEMPLATES, type TradeTemplate } from "./templates";

export const TRADE_RELEASES = ["hidden", "pilot", "live"] as const;
export type TradeRelease = (typeof TRADE_RELEASES)[number];

const settingKey = (tradeKey: string) => `trade-release:${tradeKey}`;

export function isTradeRelease(value: string | null | undefined): value is TradeRelease {
  return (TRADE_RELEASES as readonly string[]).includes(value ?? "");
}

/** The stored setting, read as a release. Repair is Live whatever is stored. */
export function releaseFromSetting(tradeKey: string, stored: string | null | undefined): TradeRelease {
  if (tradeKey === DEFAULT_TRADE_KEY) return "live";
  return isTradeRelease(stored) ? stored : "hidden";
}

/** Every trade with its release, in the templates' order. */
export async function tradeReleases(): Promise<Array<{ template: TradeTemplate; release: TradeRelease }>> {
  const stored = await getPlatformSettings(TRADE_TEMPLATES.map((t) => settingKey(t.key)));
  return TRADE_TEMPLATES.map((template) => ({
    template,
    release: releaseFromSetting(template.key, stored[settingKey(template.key)]),
  }));
}

/** The trades a new business may pick at sign up. */
export async function tradesOfferedAtSignUp(): Promise<TradeTemplate[]> {
  return (await tradeReleases()).filter((t) => t.release === "live").map((t) => t.template);
}

/** Whether the platform console may give this trade to a business. */
export function consoleMayAssign(release: TradeRelease): boolean {
  return release !== "hidden";
}

/** Platform console only: move a trade to Hidden, Pilot or Live. */
export async function setTradeRelease(tradeKey: string, release: TradeRelease): Promise<void> {
  if (tradeKey === DEFAULT_TRADE_KEY) return;
  if (!TRADE_TEMPLATES.some((t) => t.key === tradeKey)) throw new Error(`Unknown trade: ${tradeKey}`);
  await setPlatformSetting(settingKey(tradeKey), release);
}
