import { dialledPhone } from "@/lib/phone";

/**
 * Where people write to Duukar. Cloudflare Email Routing forwards it to the
 * owner's inbox (set up 2026-12-12); nothing in the app receives it.
 */
export const DUUKAR_CONTACT_EMAIL = "hello@duukar.com";

/**
 * Duukar's own WhatsApp number for new businesses asking for help, digits
 * only, from DUUKAR_HELP_WHATSAPP. Null until the owner sets one: the welcome
 * email then points to the email address instead.
 */
export function duukarHelpWhatsApp(env: Record<string, string | undefined> = process.env): string | null {
  return dialledPhone(env.DUUKAR_HELP_WHATSAPP)?.replace(/\D/g, "") ?? null;
}
