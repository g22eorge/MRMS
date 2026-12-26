import { ICON_VERSION } from "@/lib/brand/icon-version";

/**
 * The small pictures a browser or a phone shows for the site: the tab, the
 * iPhone home screen and the installed app.
 *
 * Care is Eagle Info's own shop and carries Eagle's badge; every other address
 * is Duukar and keeps Duukar's mark. Care's tab uses the eagle's head alone,
 * because the full badge blurs at that size. The files are drawn by
 * scripts/brand/make-eagle-logo.mjs. /favicon.ico follows the address too
 * (next.config.ts, rewrites).
 */

/** Raise it when Eagle's icon artwork changes, as ICON_VERSION is for Duukar's. */
const EAGLE_ICON_VERSION = "1";
const eagle = (file: string) => `/brand/${file}?v=${EAGLE_ICON_VERSION}`;

export function tabIcons(care: boolean) {
  return care
    ? {
        icon: [{ url: eagle("eagle-icon-64.png"), type: "image/png", sizes: "64x64" }],
        apple: [{ url: eagle("eagle-app-icon-180.png"), type: "image/png", sizes: "180x180" }],
      }
    : {
        icon: [{ url: `/brand/duukar-icon-64.png?v=${ICON_VERSION}`, type: "image/png", sizes: "64x64" }],
        apple: [{ url: `/apple-icon?v=${ICON_VERSION}`, type: "image/png" }],
      };
}

export function installedAppIcons(care: boolean) {
  const at = (size: 192 | 512) => (care ? eagle(`eagle-app-icon-${size}.png`) : `/pwa-icon/${size}?v=${ICON_VERSION}`);
  return [
    { src: at(192), sizes: "192x192", type: "image/png", purpose: "any" as const },
    { src: at(512), sizes: "512x512", type: "image/png", purpose: "any" as const },
    { src: at(512), sizes: "512x512", type: "image/png", purpose: "maskable" as const },
  ];
}
