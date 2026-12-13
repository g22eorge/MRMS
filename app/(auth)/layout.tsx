import type { Metadata } from "next";

// Invitations and password resets carry a code in their address, so these pages
// stay out of search results. Sign-in and sign-up opt back in on their own pages.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
