import type { NextConfig } from "next";

import { COUNTED_HOST, COUNTING_HOSTS, COUNT_ORIGIN } from "./lib/visitor-count";

/**
 * Content-Security-Policy
 *
 * 'unsafe-inline' for styles — required by Recharts (inline style attributes)
 * and Tailwind's dynamic class generation in dev mode.
 *
 * 'unsafe-inline' for scripts — required by Next's bootstrap/runtime scripts in
 * this deployment mode. Keep 'strict-dynamic' out unless per-request nonces are
 * added, otherwise some browsers reject same-origin Next.js chunks.
 *
 * CSP is sent only in production. React/Next/Turbopack dev mode uses eval and
 * runtime style injection for debugging/HMR, so applying CSP locally can leave
 * pages as unstyled HTML.
 *
 * data: for images — PDF previews and chart data-URIs.
 *
 * blob: for images — object-URL previews before file upload.
 *
 * This used to allow vercel.live, va.vercel-scripts.com, va.vercel-analytics.com
 * and a Pusher websocket, for the preview-comments widget and @vercel/analytics.
 * Neither can run here: the deployment is a container behind our own proxy and
 * the analytics package is gone. A script-src origin that nothing legitimate
 * will ever load is only useful to an attacker who finds an injection point, so
 * they are removed rather than left as harmless no-ops.
 *
 * connect-src 'self' is safe with @vercel/blob still in the tree: lib/blob-storage
 * is `server-only` and every caller is a route handler or server action, so the
 * browser uploads to /api/upload on this origin and the server forwards. Add the
 * blob host back here only if an upload ever moves to @vercel/blob/client.
 *
 * One exception, COUNTING_CSP: the repair shop's address and duukar.com may also
 * send visitor counts to Umami (lib/visitor-count.ts). No outside script is
 * allowed there either, and every other address keeps connect-src 'self'.
 */
const isProduction = process.env.NODE_ENV === "production";

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // No turso.io: the browser never spoke to the database directly even on
  // Turso, and the database is now inside the deployment's own network.
  "connect-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Do not set upgrade-insecure-requests here. The first deploy is plain HTTP
  // on APP_PORT (http://<ip>:3010). That directive rewrites every /_next
  // asset to https on the same port, which does not speak TLS, so the page
  // renders as unstyled HTML. Add it back when the reverse proxy terminates
  // HTTPS and NEXT_PUBLIC_APP_URL is https://.
].join("; ");

const COUNTING_CSP = CSP.replace("connect-src 'self'", `connect-src 'self' ${COUNT_ORIGIN}`);

/**
 * The sign-up page, each business's repair request form (/repair/<slug>) and
 * care's home page, which holds Eagle's form, alone may load Cloudflare's robot check (lib/auth/robot-check.ts): its
 * script, the small frame it draws, and its calls home. Every other page
 * keeps the stricter policy. Built on COUNTING_CSP so duukar.com/register
 * still counts visits.
 */
const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
const REGISTER_CSP = COUNTING_CSP
  .replace("script-src 'self' 'unsafe-inline'", `script-src 'self' 'unsafe-inline' ${TURNSTILE_ORIGIN}`)
  .replace("frame-src 'self'", `frame-src 'self' ${TURNSTILE_ORIGIN}`)
  .replace(/connect-src 'self'/, `connect-src 'self' ${TURNSTILE_ORIGIN}`);

const nextConfig: NextConfig = {
  // Don't advertise the framework in a response header. It tells an attacker
  // which CVEs to try and buys us nothing.
  poweredByHeader: false,
  // Self-contained server bundle. The deployment target is a Docker image on a
  // VPS, so the runtime stage copies .next/standalone and needs no node_modules
  // of its own. Note the previous Dockerfile already copied .next/standalone
  // while this option was absent, so it was copying a directory that `next
  // build` never produced.
  output: "standalone",
  // `undici` is on Next's default server-externals list, so the bundle emits a
  // bare `require("undici")` (it arrives via @vercel/blob, through
  // lib/blob-storage.ts). File tracing did not follow that require into the
  // standalone output, and the Docker image runs from standalone alone — so in
  // production every route that loads blob storage threw
  // "Cannot find module 'undici'": the photo API, uploads, the repair-request
  // API, the intake page and Settings > Branding. `next start`, which has the
  // whole node_modules beside it, never showed it. Adding undici to
  // package.json made it resolvable at build time but did not get it copied.
  // Naming it here does. It has no dependencies of its own.
  outputFileTracingIncludes: {
    "/**/*": ["./node_modules/undici/**/*"],
  },
  // Build output dir. Defaults to .next. The local commit gate
  // (scripts/build.mjs, off-CI) sets NEXT_DIST_DIR to a separate dir so
  // `next build` never cleans the running dev server's .next out from under it.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: {
    // Turbopack's on-disk dev cache (.next/dev/cache/turbopack/*.sst) is what
    // corrupts when the .next dir is disturbed mid-session, surfacing as
    // "ENOENT ... build-manifest.json" or SST-file panics on pages that recompile.
    // Run the dev server on an in-memory cache only — no disk cache to go stale.
    // Dev-only (name says ForDev); production `next build` is unaffected.
    turbopackFileSystemCacheForDev: false,
    // Job photos may be 15 MB each (lib/upload-limits). The default request
    // limit of 10 MB cut a larger photo short and the upload failed with no
    // message; this leaves room for one full-size photo and its form fields.
    proxyClientMaxBodySize: "20mb",
    // Server actions take 1 MB by default. The branding page promises logos up
    // to 2 MB and CSV imports allow 1 MB of file plus the form around it, so
    // both failed with a bare error just under their own limits (owner,
    // 2026-12-20). Each action still checks its own file size.
    serverActions: { bodySizeLimit: "3mb" },
  },
  // Every picture of ours, with or without a version after it: logos carry one
  // (LOGO_VERSION), and Next refuses a version unless this is set.
  images: { localPatterns: [{ pathname: "/**" }] },
  async redirects() {
    // Communications is absorbed into Settings → Communications; the real pages
    // live under /settings/notifications/*. The /communications/* routes are
    // page-level redirect stubs into Settings, so no config redirects for them.
    return [
      { source: "/outbox", destination: "/settings/notifications/outbox", permanent: false },
      // Module access is managed on each business's own page in the console.
      { source: "/admin/orgs", destination: "/platform", permanent: false },
      // Sales targets consolidated into the single /targets editor.
      { source: "/settings/targets", destination: "/targets", permanent: false },
      // Legacy public intake URL — the form lives at /repair.
      { source: "/repair-request", destination: "/repair", permanent: false },
      // No top-level /profile page — user profile lives under Settings.
      { source: "/profile", destination: "/settings/profile", permanent: false },
      // `/app` used to be a page (app/app/page.tsx) that sent people to the
      // dashboard or login. Inside the Docker image, which builds in /app, its
      // path collided with the home page's (/app/app/page.tsx): the production
      // build compiled the home page from that file, so `/` redirected to /login
      // on care and app instead of rendering the landing page. Same behaviour,
      // no file: the proxy's auth gate sends signed-out visitors to /login.
      { source: "/app", destination: "/dashboard", permanent: false },
    ];
  },
  async rewrites() {
    return {
      // app/favicon.ico is Duukar's. Care is Eagle Info's own shop and shows
      // Eagle's (lib/brand/site-icons.ts holds the rest of each site's icons).
      beforeFiles: [
        { source: "/favicon.ico", has: [{ type: "host", value: "care\\..*" }], destination: "/brand/eagle-favicon.ico" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    // Common headers for every route. X-Frame-Options is applied separately
    // below so that same-origin document previews (an <iframe> embedding our own
    // /api/**/pdf routes) are allowed, while app pages stay clickjacking-proof.
    const commonHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
      ...(isProduction ? [{ key: "Content-Security-Policy", value: CSP }] : []),
    ];

    return [
      { source: "/(.*)", headers: commonHeaders },
      // Later rules win, so these replace the policy above on the counting addresses.
      ...(isProduction
        ? COUNTING_HOSTS.map((host) => ({
            source: "/(.*)",
            has: [{ type: "host" as const, value: host }],
            headers: [{ key: "Content-Security-Policy", value: COUNTING_CSP }],
          }))
        : []),
      ...(isProduction
        ? [
            ...["/register", "/repair/:slug"].map((source) => ({ source, headers: [{ key: "Content-Security-Policy", value: REGISTER_CSP }] })),
            { source: "/", has: [{ type: "host" as const, value: COUNTED_HOST }], headers: [{ key: "Content-Security-Policy", value: REGISTER_CSP }] },
          ]
        : []),
      // App pages must never be framed (clickjacking protection).
      { source: "/((?!api/).*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      // API routes (PDF/document responses) may be framed by our own pages only.
      { source: "/api/:path*", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
    ];
  },
};

export default nextConfig;
