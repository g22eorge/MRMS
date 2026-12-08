import { headers } from "next/headers";

import { duukarShareCard } from "@/lib/brand/share-card";
import { isCommercialHost } from "@/lib/commercial-domain";
import { careShareCard } from "@/lib/brand/care-share-card";

export const size = {
  width: 1200,
  height: 630,
};

export const contentType = "image/png";

// One picture per site: the Duukar site shows Duukar, the repair shop's
// site shows the shop.
export default async function OpenGraphImage() {
  if (isCommercialHost((await headers()).get("host"))) return duukarShareCard(size);
  return careShareCard(size);
}
