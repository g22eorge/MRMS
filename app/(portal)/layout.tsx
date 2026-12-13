import type { Metadata } from "next";

// A business's own clients sign in here; not for search results.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
