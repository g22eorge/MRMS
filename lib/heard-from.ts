/**
 * How a business heard about Duukar: an optional question at sign-up, so the
 * owner can see which marketing brings people in. Stored on the organisation
 * as the key; shown on its page in the platform console.
 */
export const HEARD_FROM: Array<{ value: string; label: string }> = [
  { value: "FRIEND", label: "A friend or another business" },
  { value: "VISIT", label: "Someone from Duukar visited me" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "TIKTOK", label: "TikTok" },
  { value: "FACEBOOK_INSTAGRAM", label: "Facebook or Instagram" },
  { value: "GOOGLE", label: "Google search" },
  { value: "OTHER", label: "Somewhere else" },
];

/** The answer if it is one of ours, otherwise null: the question is optional. */
export function heardFromOrNull(value: unknown): string | null {
  return HEARD_FROM.some((h) => h.value === value) ? (value as string) : null;
}

export function heardFromLabel(value: string | null | undefined): string {
  return HEARD_FROM.find((h) => h.value === value)?.label ?? "Not answered";
}
