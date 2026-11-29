/**
 * Getting a PDF (or an export) out of the app on a phone.
 *
 * In an iPhone home-screen app a link that opens in a new tab goes to a Safari
 * sheet that does not share the app's sign-in, so a document link showed the
 * login page, or nothing. Sharing the link was no better: whoever received it
 * had to sign in too. So the PDF is fetched here, with the app's own session,
 * and handed over as a file.
 */

/** Same-origin addresses that answer with a generated PDF. */
const PDF_ROUTES: RegExp[] = [
  /^\/api\/jobs\/[^/]+\/(invoice|quotation|job-card|assessment-pdf)$/,
  /^\/api\/invoices\/[^/]+\/pdf$/,
  /^\/api\/(payments|sales)\/[^/]+\/receipt$/,
  /^\/api\/(quotations|credit-notes|delivery-notes|refunds)\/[^/]+$/,
  /^\/api\/clients\/[^/]+\/statement$/,
  /^\/api\/portal\/(assessment|invoice|quotation|receipt)\/[^/]+$/,
  /^\/api\/portal\/statement$/,
  // Spreadsheet and data exports break the same way.
  /^\/api\/(audit|payout-followups|procurement|reports|workspace)\/export$/,
];

export function isPdfRoute(href: string, origin: string): boolean {
  try {
    const url = new URL(href, origin);
    if (url.origin !== origin) return false;
    return PDF_ROUTES.some((route) => route.test(url.pathname));
  } catch {
    return false;
  }
}

/**
 * Procurement documents are printable pages rather than PDFs. They carry their
 * own Back and Print / Save PDF buttons, so from the home screen they open in
 * the app itself, where the sign-in is.
 */
const PRINT_PAGE_ROUTE = /^\/api\/procurement\/documents\/(purchase-request|purchase-order|goods-received|supplier-bill)\/[^/]+$/;

export function isPrintPageRoute(href: string, origin: string): boolean {
  try {
    const url = new URL(href, origin);
    return url.origin === origin && PRINT_PAGE_ROUTE.test(url.pathname);
  } catch {
    return false;
  }
}

/** Running from the home screen rather than in a browser tab. */
export function isStandaloneApp(): boolean {
  if (typeof window === "undefined") return false;
  const ios = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return ios || window.matchMedia?.("(display-mode: standalone)").matches === true;
}

function filenameFrom(disposition: string | null, fallback: string, extension: string): string {
  const match = disposition?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  // Job and document numbers carry slashes (EIS/2026/0059), which a phone
  // cannot save as a file name.
  const name = (match ? decodeURIComponent(match[1]) : fallback).replace(/[\\/:*?"<>|]+/g, "-");
  return /\.[a-z0-9]{2,5}$/i.test(name) ? name : `${name}.${extension}`;
}

function fileKind(type: string, disposition: string | null): { mime: string; extension: string } | null {
  if (type.includes("application/pdf")) return { mime: "application/pdf", extension: "pdf" };
  if (type.includes("text/csv")) return { mime: "text/csv", extension: "csv" };
  // A JSON body is a file only when sent as one (the workspace export);
  // otherwise it is the route explaining what went wrong.
  if (type.includes("application/json") && /attachment/i.test(disposition ?? "")) return { mime: "application/json", extension: "json" };
  return null;
}

export type FetchedPdf = { ok: true; file: File } | { ok: false; error: string };

/** Fetch a PDF with the current session. Errors come back as the server's own words. */
export async function fetchPdf(href: string, fallbackName = "document"): Promise<FetchedPdf> {
  let res: Response;
  try {
    res = await fetch(href, { credentials: "same-origin", cache: "no-store" });
  } catch {
    return { ok: false, error: "No connection. Try again when you're back online." };
  }
  const type = res.headers.get("content-type") ?? "";
  const disposition = res.headers.get("content-disposition");
  const kind = res.ok ? fileKind(type, disposition) : null;
  if (!kind) {
    let error = res.status === 401 || res.redirected ? "Your session has ended. Sign in again." : "The file couldn't be made.";
    if (type.includes("application/json")) {
      const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
      if (typeof body?.error === "string" && body.error.trim()) error = body.error;
    }
    return { ok: false, error };
  }
  const blob = await res.blob();
  return { ok: true, file: new File([blob], filenameFrom(disposition, fallbackName, kind.extension), { type: kind.mime }) };
}

export function canShareFile(file: File): boolean {
  return typeof navigator !== "undefined" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
}

export type ShareOutcome = "shared" | "cancelled" | "needs-tap" | "unsupported";

/**
 * Open the share sheet with the file: Save to Files, Print, WhatsApp, Mail.
 * "needs-tap" means the phone wants a fresh tap first (fetching took long
 * enough that the original tap no longer counts).
 */
export async function sharePdfFile(file: File): Promise<ShareOutcome> {
  if (!canShareFile(file)) return "unsupported";
  try {
    await navigator.share({ files: [file], title: file.name });
    return "shared";
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "AbortError") return "cancelled";
    if (name === "NotAllowedError") return "needs-tap";
    return "unsupported";
  }
}

/** Save the file through the browser's own download. */
export function downloadPdfFile(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
