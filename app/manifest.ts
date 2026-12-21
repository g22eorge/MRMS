import type { MetadataRoute } from "next";
import { headers } from "next/headers";

import { ICON_VERSION } from "@/lib/brand/icon-version";
import { isCareDomain } from "@/lib/org";

/**
 * Lets the app be added to a phone's home screen and opened full-screen, like
 * an installed app. It still needs a connection: there is no offline mode.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  // Installed from care, the app is Eagle Info's shop; from anywhere else it
  // is Duukar. The name is what the phone shows under the icon.
  const care = isCareDomain((await headers()).get("host"));
  return {
    name: care ? "Eagle Info Solutions" : "Duukar",
    short_name: care ? "Eagle Info" : "Duukar",
    description: care ? "Sales, stock, repairs and accounts for your business." : "Jobs, sales, stock and accounts for your business.",
    // The app's identity on the phone and in the Play Store wrapper. It is the
    // value browsers already derived from start_url, so installed apps are kept.
    id: "/dashboard",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    icons: [
      { src: `/pwa-icon/192?v=${ICON_VERSION}`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `/pwa-icon/512?v=${ICON_VERSION}`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `/pwa-icon/512?v=${ICON_VERSION}`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
