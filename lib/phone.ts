export type UgPhoneFormat = "e164" | "whatsapp" | "digits";

export function digitsOnly(input: string): string {
  return input.replace(/\D+/g, "");
}

/**
 * Normalize Uganda mobile numbers for SMS (E.164), WhatsApp API (256… digits), or generic digits.
 * Falls back to digit-only input when the number is not a recognizable UG mobile shape.
 */
export function normalizeUgPhone(
  input: string | null | undefined,
  options?: { format?: UgPhoneFormat },
): string | null {
  const format = options?.format ?? "e164";
  if (input == null) return null;

  const trimmed = input.trim();
  if (!trimmed) return null;

  const digits = digitsOnly(trimmed);
  if (!digits) return null;

  let normalizedDigits = digits;

  if (digits.startsWith("256")) {
    normalizedDigits = digits;
  } else if (digits.length === 10 && digits.startsWith("0")) {
    normalizedDigits = `256${digits.slice(1)}`;
  } else if (digits.length === 9 && digits.startsWith("7")) {
    normalizedDigits = `256${digits}`;
  }

  if (format === "e164") {
    return normalizedDigits.startsWith("+") ? normalizedDigits : `+${normalizedDigits}`;
  }

  return normalizedDigits.replace(/^\+/, "");
}

/** Canonical storage/display baseline — E.164 when parseable, otherwise trimmed input. */
export function normalizePhoneForStorage(input: string): string {
  return normalizeUgPhone(input, { format: "e164" }) ?? input.trim();
}

/** Human-readable display: +256 7XX XXX XXX for standard UG mobiles. */
export function formatPhoneDisplay(input: string | null | undefined): string {
  if (!input?.trim()) return "—";

  const e164 = normalizeUgPhone(input, { format: "e164" });
  if (!e164) return input.trim();

  const digits = digitsOnly(e164);
  if (digits.startsWith("256") && digits.length === 12) {
    const local = digits.slice(3);
    return `+256 ${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  }

  return e164;
}

export function phoneTelHref(input: string | null | undefined): string | null {
  const e164 = normalizeUgPhone(input, { format: "e164" });
  return e164 ? `tel:${e164}` : null;
}

export function phoneWhatsAppHref(input: string | null | undefined): string | null {
  const wa = normalizeUgPhone(input, { format: "whatsapp" });
  return wa ? `https://wa.me/${wa}` : null;
}

/** Alternate stored shapes for duplicate detection (077… vs +256…). */
export function phoneLookupVariants(input: string): string[] {
  const trimmed = input.trim();
  if (!trimmed) return [];

  const variants = new Set<string>([trimmed]);
  const e164 = normalizeUgPhone(trimmed, { format: "e164" });
  const whatsapp = normalizeUgPhone(trimmed, { format: "whatsapp" });

  const dialled = dialledPhone(trimmed);

  if (dialled) variants.add(dialled);
  if (e164) variants.add(e164);
  if (whatsapp) variants.add(whatsapp);
  if (whatsapp?.startsWith("256") && whatsapp.length === 12) {
    variants.add(`0${whatsapp.slice(3)}`);
  }

  return [...variants];
}

/**
 * A typed number as it is dialled from anywhere (+256754006344), or null when
 * it cannot be dialled: a Ugandan one (07..., 7..., 256...), or one from
 * elsewhere with its country code after + or 00. A Ugandan number is checked
 * digit for digit, so 9754 006 344 (the first 0 mistyped) is refused, not
 * saved as a client nobody can call.
 */
export function dialledPhone(input: string | null | undefined): string | null {
  const text = input ?? "";
  const digits = digitsOnly(text);
  // Anything may sit before the +: a bracket, or the invisible mark a contact
  // app adds. The "(0)" of "+44 (0)20..." is not dialled from abroad.
  const abroad = /^\D*\+/.test(text) ? digitsOnly(text.replace("(0)", ""))
    : digits.startsWith("00") ? digits.slice(2)
    : digits.length > 9 && digits.startsWith("256") ? digits
    : null;

  if (abroad === null || abroad.startsWith("256")) {
    const local = (abroad === null ? digits : abroad.slice(3)).replace(/^0/, "");
    // Nine digits starting 256 are a full number with some missing.
    if (abroad === null && local.startsWith("256")) return null;
    return /^[2-47]\d{8}$/.test(local) ? `+256${local}` : null;
  }
  // Country code 7 always takes 11 digits: +754006344 is a Ugandan number.
  if (abroad.startsWith("7") && abroad.length !== 11) return null;
  return /^[1-9]\d{8,14}$/.test(abroad) ? `+${abroad}` : null;
}

export function isPlausiblePhone(input: string | null | undefined): boolean {
  return dialledPhone(input) !== null;
}

/** Whether two inputs are the same dialable number, whatever their spelling. */
export function samePhoneNumber(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeUgPhone(a, { format: "digits" });
  return left !== null && left === normalizeUgPhone(b, { format: "digits" });
}

export type CallableNumber = { display: string; href: string };

/**
 * The numbers in a phone field that can be dialled, each with its tel: link.
 * One field sometimes holds two ("0785343564 or 0785199945"), and some hold
 * something too short to be a number ("345"); those get no link, so a tap
 * never dials a number that is not there.
 */
export function callableNumbers(input: string | null | undefined): CallableNumber[] {
  if (!input?.trim()) return [];
  return input
    .split(/\s*(?:\bor\b|\/|,|;|&)\s*/i)
    .flatMap((part) => {
      const e164 = normalizeUgPhone(part, { format: "e164" });
      if (!e164) return [];
      const digits = digitsOnly(e164);
      const ok = digits.startsWith("256") ? digits.length === 12 : !digits.startsWith("0") && digits.length >= 10 && digits.length <= 15;
      return ok ? [{ display: formatPhoneDisplay(part), href: `tel:${e164}` }] : [];
    });
}
