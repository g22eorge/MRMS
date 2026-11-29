/**
 * Plain labels for values stored as codes ("PARTIALLY_RETURNED", "POSTED",
 * "TECHNICIAN_EXTERNAL"). Screens show these; raw codes read as a system
 * error to a shop owner. Sentence case, with a few names that the plain
 * conversion would get wrong.
 */
const OVERRIDES: Record<string, string> = {
  ADMIN: "Admin",
  OPS: "Operations",
  FRONT_DESK: "Front desk",
  TECHNICIAN_INTERNAL: "Technician",
  TECHNICIAN_EXTERNAL: "External technician",
  TECH_MANAGER: "Technician manager",
  SALES_MANAGER: "Sales manager",
  MOBILE_MONEY: "Mobile money",
  MTN_MOMO: "MTN MoMo",
  AIRTEL_MONEY: "Airtel Money",
  POS: "Point of sale",
  VAT: "VAT",
  PARTIALLY_RETURNED: "Part returned",
  PART_PAID: "Part paid",
  READY_FOR_PICKUP: "Ready for pickup",
  AWAITING_APPROVAL: "Awaiting approval",
};

export function enumLabel(value: string | null | undefined, fallback = "—"): string {
  if (!value) return fallback;
  const key = String(value).trim();
  if (OVERRIDES[key]) return OVERRIDES[key];
  // Already readable (has lower case): leave it alone.
  if (/[a-z]/.test(key)) return key;
  const words = key.toLowerCase().split(/[_\s]+/).filter(Boolean);
  if (words.length === 0) return fallback;
  return words.map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}
