/** Which rows of the console's "Needs attention" list the reader closed. No server imports: both sides use it. */
export const ATTENTION_COOKIE = "platform_attention_closed";

/**
 * A row's short name in the cookie. It is made from what the row is about (a
 * trial's end date, the newest error), so a row comes back when that changes.
 */
export function attentionKey(...parts: Array<string | number | null | undefined>): string {
  const text = parts.join("|");
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677);
  }
  return ((a >>> 0) * 4096 + ((b >>> 0) % 4096)).toString(36);
}

export function readClosed(cookie: string | undefined): string[] {
  return (cookie ?? "").split(".").filter((key) => /^[0-9a-z]{1,9}$/.test(key));
}

/**
 * Only keys still on the list are kept, so a fault that is put right and comes
 * back is shown again. The newest 350 fit in one cookie.
 */
export function closedCookieValue(closed: string[], onList: string[]): string {
  return closed.filter((key) => onList.includes(key)).slice(-350).join(".");
}
