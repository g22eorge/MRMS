/**
 * What the code step of sign-in says when a code is refused. The auth library
 * answers 401 both for a wrong code and for a sign-in that has expired, and
 * tells them apart only by the error code in the body. Only an expired sign-in
 * needs starting again; a wrong code just needs another try.
 */
export function twoStepRefusal(status: number, errorCode: string | null | undefined, mode: "app" | "backup"): string {
  if (status === 429) return "Too many attempts. Wait a few minutes.";
  if (status === 401 && errorCode === "INVALID_TWO_FACTOR_COOKIE") return "Your sign-in timed out. Start again.";
  return mode === "app"
    ? "That code isn't right. Codes change every 30 seconds."
    : "That backup code isn't right, or was already used.";
}
