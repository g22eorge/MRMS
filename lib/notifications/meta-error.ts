/**
 * The numeric Meta error code inside a provider error message, such as
 * `... {"error":{"message":"(#133010) Account not registered","code":133010}}`.
 * Some send paths keep only the text, so the code is read back from it.
 */
export function metaErrorCodeFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = text.match(/"code"\s*:\s*(\d+)/) ?? text.match(/\(#(\d+)\)/);
  return match ? match[1] : null;
}

/** The outbox's lastErrorCode for a failed WhatsApp send. */
export function whatsappErrorCode(errorCode: string | null | undefined, error: string | null | undefined): string {
  const code = errorCode || metaErrorCodeFromText(error);
  return code ? `API_ERROR_${code}` : "SEND_ERROR";
}
