/** Shared by the server loader and the client warning bar; no server imports. */
export type MessagingAlert = {
  title: string;
  detail: string;
  href: string;
  /** When the newest failure happened (ms). Closing the warning hides it until a later one. */
  latestAt: number;
};

/** Cookie holding `latestAt` of the warning the reader closed. */
export const ALERT_DISMISS_COOKIE = "dash_msg_alert_closed";

/**
 * Whether a closed warning stays closed: only while nothing has failed since
 * it was closed. A missing or unreadable cookie value means "not closed".
 */
export function alertStaysClosed(dismissedAt: number | null | undefined, latestFailureAt: number): boolean {
  return typeof dismissedAt === "number" && Number.isFinite(dismissedAt) && dismissedAt >= latestFailureAt;
}
