import { dialledPhone } from "@/lib/phone";

/**
 * Where people write to Duukar. Cloudflare Email Routing forwards it to the
 * owner's inbox (set up 2026-12-12); nothing in the app receives it.
 */
export const DUUKAR_CONTACT_EMAIL = "hello@duukar.com";

/** Duukar's WhatsApp for new businesses asking for help (owner, 2026-12-23). */
export const DUUKAR_HELP_WHATSAPP = "0772006344";

/**
 * That number, digits only, as WhatsApp's link wants it. DUUKAR_HELP_WHATSAPP
 * on the server replaces it without a code change.
 */
export function duukarHelpWhatsApp(env: Record<string, string | undefined> = process.env): string | null {
  return dialledPhone(env.DUUKAR_HELP_WHATSAPP?.trim() || DUUKAR_HELP_WHATSAPP)?.replace(/\D/g, "") ?? null;
}
