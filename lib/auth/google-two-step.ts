import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { twoFactor } from "better-auth/plugins";

const isCallback = (path: string | undefined) => path?.startsWith("/callback/") ?? false;

/**
 * Two-step sign-in, asked for after Google as well as after a password.
 *
 * The library's own check runs only on its password sign-ins, so Google would
 * skip the code. Its hook is reused here, not copied: it takes the new session
 * away again and leaves the short-lived cookie that /login/verify completes.
 */
export function twoFactorEverywhere(options: Parameters<typeof twoFactor>[0]) {
  const plugin = twoFactor(options);
  for (const hook of plugin.hooks.after) {
    const matches = hook.matcher;
    hook.matcher = (context) => matches(context) || isCallback(context.path);
  }
  return plugin;
}

/** The library answers that hook with JSON. Coming back from Google, it has to be a page. */
export const codeStepAfterGoogle = {
  id: "code-step-after-google",
  hooks: {
    after: [
      {
        matcher: (context) => isCallback(context.path),
        handler: createAuthMiddleware(async (ctx) => {
          const answer = ctx.context.returned as { twoFactorRedirect?: boolean } | undefined;
          if (!answer?.twoFactorRedirect) return;
          const wanted = ctx.context.responseHeaders?.get("location") ?? "/dashboard";
          throw ctx.redirect(`/login/verify?callbackURL=${encodeURIComponent(wanted)}`);
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
