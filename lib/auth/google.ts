import type { TxClient } from "@/lib/prisma";

/**
 * Sign in with Google: an extra way into an account that already exists.
 *
 * A person connects it themselves in Settings -> Profile, with their password.
 * Nothing is matched by email address: sign-up here verifies no address, so
 * an account made in someone's name could otherwise be joined to their Google.
 */
type Env = Record<string, string | undefined>;

/** Google's two keys, or null: without both, there is no button and no route. */
export function googleKeys(env: Env = process.env): { clientId: string; clientSecret: string } | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/**
 * Google returns people to one address (BETTER_AUTH_URL), and the sign-in it
 * finishes there must have started there. The app answers on others too, such
 * as www: from those, this is the origin to go to first. Null when already there.
 */
export function googleElsewhere(host: string | null, env: Env = process.env): string | null {
  try {
    const home = new URL(env.BETTER_AUTH_URL || env.NEXT_PUBLIC_APP_URL || "");
    return home.host === host?.trim().toLowerCase() ? null : home.origin;
  } catch {
    return null;
  }
}

/**
 * Whoever sets a password should end up the only one who can get in, so every
 * change or reset of one disconnects Google. It can be connected again.
 */
export async function disconnectGoogle(db: Pick<TxClient, "account">, userId: string): Promise<boolean> {
  const { count } = await db.account.deleteMany({ where: { userId, providerId: "google" } });
  return count > 0;
}

/** What to say when Google sign-in comes back with an error code in the address. */
export function googleRefusal(code: unknown): string | null {
  if (typeof code !== "string" || !code) return null;
  switch (code) {
    case "access_denied":
      return "Google sign-in was cancelled.";
    case "signup_disabled":
    case "account_not_linked":
      return "That Google account isn't connected. Sign in with your password, then connect it in Settings > Profile.";
    case "account_already_linked_to_different_user":
      return "That Google account is already connected to someone else.";
    case "account_disabled":
      return "This account is deactivated. Contact an administrator.";
    case "two_step_needed":
      return "This account needs two-step sign-in on before it can use Google.";
    default:
      return "Google sign-in didn't work. Try again.";
  }
}
