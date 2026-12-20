import { clientStatusWords } from "@/lib/trades/status-words";

/**
 * What a client reads for a job's status in the portal. The staff app has more
 * stages than a client needs; the wording follows the public status page.
 */
const LABELS: Record<string, string> = clientStatusWords();

/** "PARTIALLY_PAID" -> "Partially paid". For any stored status word. */
export function plainStatus(value: string): string {
  const words = value.replaceAll("_", " ").toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function portalStatusLabel(status: string): string {
  return LABELS[status] ?? plainStatus(status);
}
