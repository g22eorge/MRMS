/**
 * How long a text message is, the way the networks count it.
 *
 * A message in the ordinary alphabet holds 160 characters, or 153 in each
 * part once it is split. One character outside that alphabet (an emoji, a
 * curly quote) makes the whole message hold 70, or 67 in each part. Each part
 * is charged as a message.
 */
const BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
/** In the ordinary alphabet, but each takes the room of two. */
const DOUBLE = "^{}\\[~]|€";

export type SmsShape = {
  /** Characters as the network counts them. */
  length: number;
  parts: number;
  /** The characters that forced the short form, if any. */
  special: string[];
};

export function smsShape(text: string): SmsShape {
  const chars = [...text];
  const special = [...new Set(chars.filter((c) => !BASIC.includes(c) && !DOUBLE.includes(c)))];
  if (special.length > 0) {
    // Counted in 16-bit units: an emoji takes two.
    const length = text.length;
    return { length, parts: length <= 70 ? (length === 0 ? 0 : 1) : Math.ceil(length / 67), special };
  }
  const length = chars.reduce((n, c) => n + (DOUBLE.includes(c) ? 2 : 1), 0);
  return { length, parts: length === 0 ? 0 : length <= 160 ? 1 : Math.ceil(length / 153), special };
}

/** What to tell someone writing an SMS, or nothing when it is one plain part. */
export function smsWarnings(shape: SmsShape): string[] {
  const out: string[] = [];
  if (shape.parts > 1) out.push(`This goes as ${shape.parts} text messages joined together, and each one is charged.`);
  if (shape.special.length > 0) {
    out.push(`${shape.special.slice(0, 5).join(" ")} ${shape.special.length === 1 ? "is not a plain text character, so it" : "are not plain text characters, so they"} cut the room in each message from 160 to 70. Plain letters cost less.`);
  }
  return out;
}
