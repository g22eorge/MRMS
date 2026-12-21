/**
 * Stored codes (BRANDING_UPDATED, FRONT_DESK) and raw records are how the
 * database keeps things. On screen they are shown as words.
 */

const MAX_DETAILS = 180;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

/** BRANDING_UPDATED → "Branding updated". Text that is already words is kept. */
export function plainCode(code: string | null | undefined): string {
  if (!code) return "";
  const joinedWords = /^[A-Z][a-z0-9]+([A-Z][a-z0-9]+)+$/.test(code); // GoodsReceived
  if (!joinedWords && !/^[A-Za-z0-9]+([_.][A-Za-z0-9]+)+$/.test(code) && !/^[A-Z0-9]+$/.test(code)) return code;
  const words = code.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_.]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** companyName → "Company name". */
function plainKey(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_.]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function plainValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "none";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (Array.isArray(value)) return `${value.length} ${value.length === 1 ? "item" : "items"}`;
  if (typeof value === "object") {
    const count = Object.keys(value).length;
    return `${count} ${count === 1 ? "detail" : "details"}`;
  }
  if (typeof value === "string" && ISO_DATE.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    }
  }
  // A stored code (PAST_DUE, PREMIUM) reads as words. Short capitals are left:
  // they are currencies and abbreviations (UGX, VAT), not codes.
  if (typeof value === "string" && /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/.test(value) && (value.includes("_") || value.length >= 5)) {
    return plainCode(value);
  }
  return String(value);
}

/** A stored record as "Name: value, Name: value", cut to a readable length. */
/**
 * `status` words a job status in the business's trade (lib/trades/status-words);
 * without it a status reads as its code in plain words, which is repair's.
 */
export function plainDetails(json: string | null | undefined, words: { status?: (code: string) => string | null } = {}): string {
  if (!json) return "-";
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return json.slice(0, MAX_DETAILS);
  }
  const text =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? Object.entries(parsed)
          .map(([key, value]) => {
            const status = /status$/i.test(key) && typeof value === "string" ? words.status?.(value) : null;
            return `${plainKey(key)}: ${status ?? plainValue(value)}`;
          })
          .join(", ")
      : plainValue(parsed);
  return text.length > MAX_DETAILS ? `${text.slice(0, MAX_DETAILS)}…` : text;
}
