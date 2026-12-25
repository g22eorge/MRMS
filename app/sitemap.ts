import type { MetadataRoute } from "next";

import { commercialOrigin, isCommercialHost } from "@/lib/commercial-domain";
import { liveAudiences } from "@/lib/duukar-audiences-live";
import { getSiteUrl, visitorHost } from "@/lib/site-url";

// Resolved per request, never prerendered — see lib/site-url.ts.
export const dynamic = "force-dynamic";

/**
 * Only pages that open by themselves. /repair and /address redirect: from
 * Duukar's address, to Eagle Info's own website and map pin.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (isCommercialHost(await visitorHost())) {
    // Older addresses answer too; Google is sent to the one in use.
    const base = commercialOrigin();
    return [
      { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
      ...(await liveAudiences()).map((a) => ({ url: `${base}/for/${a.slug}`, changeFrequency: "monthly" as const, priority: 0.8 })),
      { url: `${base}/help/install`, changeFrequency: "monthly", priority: 0.5 },
      { url: `${base}/terms`, changeFrequency: "yearly", priority: 0.3 },
      { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    ];
  }

  const base = await getSiteUrl();
  return [
    { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/status`, changeFrequency: "yearly", priority: 0.7 },
  ];
}
