import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Encryption for keys a business gives us to act on its behalf: its WhatsApp
 * access token and its Africa's Talking API key.
 *
 * These used to sit in the database as plain text, so anyone holding a copy of
 * the database or a backup could send messages, and spend credit, in every
 * business's name. Now each value is sealed with AES-256-GCM before it is
 * written and opened only when a message is sent.
 *
 * Which key seals it:
 *   - DATA_ENCRYPTION_KEY, when set: 32 random bytes, base64. Kept apart from the
 *     sign-in secret, so either can change without the other.
 *   - otherwise a key derived from BETTER_AUTH_SECRET (HKDF, its own label), so
 *     a server with no new setting still encrypts from the first deploy.
 * The stored value names which one it used ("k" or "a"), so setting
 * DATA_ENCRYPTION_KEY later leaves older values readable; they move to the new
 * key the next time the business saves its settings or the startup pass runs.
 *
 * Stored form: enc:v1:<k|a>:<iv>:<tag>:<ciphertext>, each part base64url.
 * A value without the prefix is a plain value from before this change; it is
 * read as it is, so nothing breaks before the startup pass seals it.
 */

const PREFIX = "enc:v1:";
const HKDF_LABEL = "duukar:org-provider-keys:v1";

type KeyId = "k" | "a";

function dedicatedKey(): Buffer | null {
  const raw = process.env.DATA_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must be 32 bytes, base64 encoded (openssl rand -base64 32)");
  return key;
}

function derivedKey(): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("No key to encrypt provider keys: set DATA_ENCRYPTION_KEY or BETTER_AUTH_SECRET");
  return Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), HKDF_LABEL, 32));
}

function keyFor(id: KeyId): Buffer {
  if (id === "k") {
    const key = dedicatedKey();
    if (!key) throw new Error("This value was sealed with DATA_ENCRYPTION_KEY, which is not set");
    return key;
  }
  return derivedKey();
}

function currentKeyId(): KeyId {
  return dedicatedKey() ? "k" : "a";
}

export function isSealed(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(PREFIX);
}

/** True when the value is sealed with the key a new value would use. */
export function isSealedWithCurrentKey(value: string | null | undefined): boolean {
  return typeof value === "string" && isSealed(value) && value.slice(PREFIX.length, PREFIX.length + 1) === currentKeyId();
}

/** Seal a value for storage. Empty stays empty: "no key" is not a secret. */
export function seal(plain: string): string;
export function seal(plain: string | null): string | null;
export function seal(plain: string | null): string | null {
  if (plain === null || plain === "") return plain;
  if (isSealed(plain)) return plain;
  const id = currentKeyId();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(id), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${id}:${iv.toString("base64url")}:${tag.toString("base64url")}:${body.toString("base64url")}`;
}

/**
 * Open a stored value. A plain value from before encryption comes back as it
 * is. A value that cannot be opened (wrong key, changed text) throws, so a
 * caller never sends a message with garbage for a key.
 */
export function unseal(stored: string): string;
export function unseal(stored: string | null): string | null;
export function unseal(stored: string | null): string | null {
  if (stored === null || stored === "" || !isSealed(stored)) return stored;
  const parts = stored.slice(PREFIX.length).split(":");
  if (parts.length !== 4 || (parts[0] !== "k" && parts[0] !== "a")) throw new Error("Stored key is not in a known sealed form");
  const [id, iv, tag, body] = parts as [KeyId, string, string, string];
  const decipher = createDecipheriv("aes-256-gcm", keyFor(id), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}

/** Seal again with the current key: a plain value, or one sealed with an older key. */
export function reseal(stored: string | null): string | null {
  if (stored === null || stored === "" || isSealedWithCurrentKey(stored)) return stored;
  return seal(unseal(stored));
}

/** Last four characters, for a settings screen that confirms a key is saved. */
export function lastFour(plain: string | null | undefined): string {
  if (!plain) return "";
  return plain.length <= 4 ? "****" : `****${plain.slice(-4)}`;
}
