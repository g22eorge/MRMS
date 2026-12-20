import type { Metadata } from "next";

import { clientTabTitle } from "@/lib/client-tab-title";
import { getPortalSession } from "@/lib/portal-auth";
import { prisma } from "@/lib/prisma";
import { TradeSkin } from "@/components/trades/TradeIcon";

// A business's own clients sign in here; not for search results.
export async function generateMetadata(): Promise<Metadata> {
  const session = await getPortalSession();
  return { title: await clientTabTitle("Client portal", session?.org.name), robots: { index: false, follow: false } };
}

// The business's trade colour on its clients' pages (lib/trades/look); none for repair.
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const session = await getPortalSession().catch(() => null);
  const tradeKey = session
    ? (await prisma.organization.findUnique({ where: { id: session.org.id }, select: { tradeKey: true } }).catch(() => null))?.tradeKey
    : null;
  return <><TradeSkin tradeKey={tradeKey} />{children}</>;
}
