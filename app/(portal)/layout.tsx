import type { Metadata } from "next";

import { clientTabTitle } from "@/lib/client-tab-title";
import { getPortalSession } from "@/lib/portal-auth";

// A business's own clients sign in here; not for search results.
export async function generateMetadata(): Promise<Metadata> {
  const session = await getPortalSession();
  return { title: await clientTabTitle("Client portal", session?.org.name), robots: { index: false, follow: false } };
}

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
