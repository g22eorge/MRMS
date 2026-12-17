import type { Metadata } from "next";

import { ConnectionGuard } from "@/components/layout/ConnectionGuard";

// Invitations and password resets carry a code in their address, so these pages
// stay out of search results. Sign-in and sign-up opt back in on their own pages.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  // Signed out is where an installed app opens first, so the "No connection"
  // page and banner start here, not only after sign-in.
  return (
    <>
      <ConnectionGuard />
      {children}
    </>
  );
}
