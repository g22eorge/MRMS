/**
 * Next calls register() once when a server starts. It seals any business's
 * messaging keys still stored as plain text (lib/org-whatsapp-config.ts). A
 * failure is logged and never stops the server: an unsealed key keeps working.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  try {
    const { sealStoredProviderKeys } = await import("@/lib/org-whatsapp-config");
    const { sealed, failed } = await sealStoredProviderKeys();
    if (sealed || failed) console.log(`[org-keys] sealed ${sealed} stored key row(s), ${failed} failed`);
  } catch (error) {
    console.error("[org-keys] startup sealing skipped:", error instanceof Error ? error.message : error);
  }
}

/**
 * Next calls onRequestError for every uncaught error in a page, a route
 * handler or a server action. It is written to the ErrorEvent table for the
 * platform console (see lib/error-events.ts).
 */
export async function onRequestError(
  error: unknown,
  request: { path?: string; method?: string },
  context: { routePath?: string; routeType?: string },
) {
  // The Prisma client only runs on the Node runtime.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { recordErrorEvent } = await import("@/lib/error-events");
  const digest = error && typeof error === "object" && "digest" in error ? String((error as { digest?: unknown }).digest ?? "") : "";
  await recordErrorEvent(error, {
    route: context?.routePath ?? null,
    path: request?.path ?? null,
    method: request?.method ?? null,
    kind: context?.routeType ?? null,
    digest: digest || null,
  });

  // The owner hears of a new kind of failure the day it first happens
  // (lib/ops-alerts.ts), without the details that could name a customer.
  const { fingerprintOf, withoutAddresses } = await import("@/lib/error-events");
  const { readOnlyMessage } = await import("@/lib/read-only-refusal");
  if (readOnlyMessage(digest || null)) return;
  const message = withoutAddresses(error instanceof Error ? error.message || error.name : String(error)).slice(0, 300);
  const route = context?.routePath ?? null;
  const { alertServerError } = await import("@/lib/ops-alerts");
  await alertServerError({ message, route, fingerprint: fingerprintOf(message, route) });
}
