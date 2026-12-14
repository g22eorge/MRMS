import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";

import { disconnectGoogle, googleKeys } from "@/lib/auth/google";
import { codeStepAfterGoogle, twoFactorEverywhere } from "@/lib/auth/google-two-step";
import { commercialOrigins } from "@/lib/commercial-domain";
import { prisma } from "@/lib/prisma";

function normalizeOrigin(value: string | undefined) {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

function collectTrustedOrigins() {
  const hardcoded = [
    "https://care.eagleinfosolutions.com",   // main (single-tenant)
    ...commercialOrigins(),                  // commercial (multi-tenant), lib/commercial-domain.ts
  ];

  const devOrigins = process.env.NODE_ENV === "production"
    ? []
    : [
        "http://localhost:3000",
        "http://localhost:3001",
        "http://localhost:3002",
        "http://localhost:3003",
        "http://localhost:4173",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
        "http://127.0.0.1:3002",
        "http://127.0.0.1:3003",
        "http://127.0.0.1:4173",
      ];

  const fromSingleEnv = [
    normalizeOrigin(process.env.BETTER_AUTH_URL),
    normalizeOrigin(process.env.NEXT_PUBLIC_APP_URL),
    normalizeOrigin(process.env.AUTH_URL),
    // VERCEL_URL is injected for every deployment including preview PRs.
    // Only trust it in non-production to avoid trusting arbitrary PR preview URLs in prod.
    process.env.NODE_ENV !== "production" && process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : null,
  ].filter((origin): origin is string => Boolean(origin));

  const fromListEnv = (process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((part) => normalizeOrigin(part))
    .filter((origin): origin is string => Boolean(origin));

  return Array.from(new Set([...hardcoded, ...devOrigins, ...fromSingleEnv, ...fromListEnv]));
}

const trustedOrigins = collectTrustedOrigins();

function assertProductionAuthConfig() {
  const isRuntimeProduction = process.env.NODE_ENV === "production"
    && process.env.NEXT_PHASE !== "phase-production-build"
    && process.env.CI !== "true"
    && process.env.GITHUB_ACTIONS !== "true";

  if (!isRuntimeProduction) return;

  if (!process.env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET.length < 32) {
    throw new Error("Missing BETTER_AUTH_SECRET: set a stable production secret of at least 32 characters");
  }

  if (!normalizeOrigin(process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL)) {
    throw new Error("Missing BETTER_AUTH_URL or NEXT_PUBLIC_APP_URL: set the production app URL");
  }
}

assertProductionAuthConfig();

const google = googleKeys();

/** What Google sends beside the account's ID. None of it is kept. */
const NOTHING_FROM_GOOGLE = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  scope: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

export const auth = betterAuth({
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL,
  trustedOrigins,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  // Two-step sign-in with an authenticator app, opt-in per user from Settings
  // -> Profile. A user without it signs in exactly as before; one with it is
  // asked for a six-digit code after their password. Ten single-use backup
  // codes cover a lost phone, and an administrator can switch it off for a
  // locked-out colleague (resetUserTwoFactor).
  // After Google too: lib/auth/google-two-step.ts.
  plugins: [twoFactorEverywhere({ issuer: "Duukar" }), codeStepAfterGoogle],
  // Only for accounts that connected it (lib/auth/google.ts). A token handed
  // straight to the API is refused: it would skip the callback and its code step.
  socialProviders: google
    ? { google: { ...google, disableSignUp: true, disableIdTokenSignIn: true, prompt: "select_account" } }
    : {},
  // Nothing here calls these, and each goes round a rule of ours: the first
  // changes a password without disconnecting Google, the second can remove the
  // password itself, the third answers password guesses without a limit.
  disabledPaths: ["/change-password", "/unlink-account", "/verify-password"],
  account: {
    updateAccountOnSignIn: false,
    accountLinking: { disableImplicitLinking: true, allowDifferentEmails: true },
  },
  // Where a sign-in that lost its way lands, instead of the library's own page.
  onAPIError: { errorURL: "/login" },
  databaseHooks: {
    account: {
      create: {
        // Nothing here calls Google on anyone's behalf, so its keys are not kept.
        before: async (account) =>
          account.providerId === "google"
            ? { data: { ...account, ...NOTHING_FROM_GOOGLE } }
            : undefined,
        after: async (account) => {
          if (account.providerId !== "google") return;
          const user = await prisma.user.findUnique({ where: { id: account.userId }, select: { orgId: true } });
          const { recordAudit } = await import("@/lib/audit/record");
          await recordAudit({ orgId: user?.orgId ?? null, actorUserId: account.userId, entityType: "User", entityId: account.userId, action: "GOOGLE_CONNECTED", summary: "Connected Google sign-in" });
        },
      },
      update: {
        // Connecting the same Google account again updates the row.
        before: async (account) =>
          account.providerId === "google" ? { data: { ...account, ...NOTHING_FROM_GOOGLE } } : undefined,
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    // Self-service reset from /forgot-password. The link lands on
    // /reset-password with a single-use token good for an hour. Sending is a
    // no-op until RESEND_API_KEY is set, and the page says so instead of
    // pretending to send.
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      const { sendPasswordResetEmail } = await import("@/lib/email");
      await sendPasswordResetEmail(user.email, user.name ?? "there", url);
    },
    // They have just chosen their own password, so a pending forced change
    // from an admin reset is satisfied.
    onPasswordReset: async ({ user }) => {
      await prisma.user.update({ where: { id: user.id }, data: { mustChangePassword: false } }).catch(() => null);
      await disconnectGoogle(prisma, user.id);
    },
  },
  user: {
    // Asked before Google signs anyone in or is connected.
    validateUserInfo: async ({ user, source }) => {
      if (source.method !== "oauth") return;
      const account = user.id
        ? await prisma.user.findUnique({ where: { id: user.id }, select: { email: true, isActive: true, deletedAt: true, twoFactorEnabled: true } })
        : null;
      if (!account) return { error: "signup_disabled" };
      if (!account.isActive || account.deletedAt) return { error: "account_disabled" };
      const { userHasPlatformConsoleAccess } = await import("@/lib/platform/login-redirect");
      // These accounts reach every business, so Google alone must never open one.
      if (!account.twoFactorEnabled && (await userHasPlatformConsoleAccess(account.email))) return { error: "two_step_needed" };
    },
    additionalFields: {
      role: {
        type: "string",
        required: true,
        defaultValue: "OPS",
        input: false,
      },
      isActive: {
        type: "boolean",
        required: true,
        defaultValue: true,
        input: false,
      },
      orgId: {
        type: "string",
        required: false,
        input: false,
      },
    },
  },
  session: {
    // Keep sessions reasonably short.
    // expiresIn: session lifetime (seconds)
    // disableSessionRefresh: prevents extending sessions indefinitely
    expiresIn: 60 * 60 * 8, // 8 hours
    disableSessionRefresh: true,
    cookieCache: { enabled: true, maxAge: 60 * 5 }, // 5 minutes
  },
});
