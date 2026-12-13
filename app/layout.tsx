import { ICON_VERSION } from "@/lib/brand/icon-version";
import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { Toaster } from "sonner";

import { PdfLinkHandler } from "@/components/shared/PdfLinkHandler";
import { Barlow, Barlow_Condensed, DM_Serif_Display, Manrope } from "next/font/google";

import { ThemeProvider, type Theme } from "@/components/layout/ThemeProvider";
import { SiteBrandProvider } from "@/components/layout/SiteBrand";
import { VisitorCount } from "@/components/public/VisitorCount";
import { commercialOrigin } from "@/lib/commercial-domain";
import { isCareDomain } from "@/lib/org";
import { visitorHost } from "@/lib/site-url";
import "./globals.css";

// Manrope and DM Serif Display — the pair eagleinfosolutions.com is set in, so
// a customer moving from the website to an invoice sees one company rather than
// two. Inter was here before and is the reason the dashboard read as generic
// SaaS: it is the face Stripe, Linear and Figma all use.
//
// Both are self-hosted by Next.js, so there is no render-blocking request to
// Google and no layout shift.
const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-inter", // consumed as --font-inter throughout globals.css
  display: "swap",
  weight: ["400", "500", "600", "700", "800"],
});

// Headings only, and only one weight exists. The website pairs it the same way:
// a serif display over a sans body is most of why that page reads established
// rather than templated.
const dmSerif = DM_Serif_Display({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
  weight: ["400"],
});

// Barlow and Barlow Condensed are used by the public repair landing only — the
// condensed cut carries its signage-weight headings, the regular its body copy.
// preload:false keeps them out of the <head> of every app route; the browser
// fetches them only where the CSS variables are actually applied.
const barlow = Barlow({
  subsets: ["latin"],
  variable: "--font-barlow",
  display: "swap",
  weight: ["400", "500", "600"],
  preload: false,
});

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  variable: "--font-barlow-condensed",
  display: "swap",
  weight: ["600", "700"],
  preload: false,
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://localhost:3000";
const ogImage = `${siteUrl}/eagle-info-logo.png`;

const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Duukar",
    template: "%s | Duukar",
  },
  description: "Business management platform for repairs, sales, inventory, finance, documents, and daily operations.",
  // No canonical here: every page inherits it, and each one then tells Google
  // it is a copy of the homepage. A page that wants one sets its own.
  openGraph: {
    title: "Duukar",
    description: "Business management platform for repairs, sales, inventory, finance, documents, and daily operations.",
    url: "/",
    siteName: "Duukar",
    type: "website",
    images: [{ url: ogImage, width: 512, height: 512, alt: "Duukar" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Duukar",
    description: "Business management platform for repairs, sales, inventory, finance, documents, and daily operations.",
    images: [ogImage],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Duukar", statusBarStyle: "black" },
  icons: {
    icon: [{ url: `/brand/duukar-icon-64.png?v=${ICON_VERSION}`, type: "image/png", sizes: "64x64" }],
    apple: [{ url: `/apple-icon?v=${ICON_VERSION}`, type: "image/png" }],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-snippet": -1, "max-image-preview": "large" },
  },
};

// Care is Eagle Info's own shop: its tab says Eagle Info Solutions, not the
// product name (components/layout/SiteBrand.tsx).
export async function generateMetadata(): Promise<Metadata> {
  if (!isCareDomain(await visitorHost())) {
    // The Duukar site: share links and their picture (app/opengraph-image.tsx,
    // which draws the Duukar card on this host) resolve against the commercial
    // address. On the default base, care's, a shared app page showed the
    // repair shop's card and linked to care.
    return {
      ...metadata,
      metadataBase: new URL(commercialOrigin()),
      openGraph: { ...metadata.openGraph, images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Duukar" }] },
      twitter: { ...metadata.twitter, images: ["/twitter-image"] },
    };
  }
  const name = "Eagle Info Solutions";
  return {
    ...metadata,
    title: { default: name, template: `%s | ${name}` },
    openGraph: { ...metadata.openGraph, title: name, siteName: name, images: [{ url: ogImage, width: 512, height: 512, alt: name }] },
    twitter: { ...metadata.twitter, title: name },
    appleWebApp: { capable: true, title: name, statusBarStyle: "black" },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Allow user scaling — required by WCAG 2.1 SC 1.4.4 and iOS accessibility
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = await cookies();
  const site = isCareDomain(await visitorHost()) ? "care" : "app";
  const stored = cookieStore.get("theme")?.value as string | undefined;
  // Normalise legacy "dark" → "blackgold"; anything unknown → "system".
  const initialTheme: Theme =
    stored === "dark" ? "blackgold" :
    stored === "light" || stored === "blackgold" || stored === "navy" ? stored :
    "system";

  const themeClass =
    initialTheme === "light" ? "light" :
    initialTheme === "blackgold" ? "theme-blackgold" :
    initialTheme === "navy" ? "theme-blackgold theme-navy" :
    "";

  return (
    // suppressHydrationWarning: the theme class is finalized on the client and
    // browser extensions inject attributes on <html> (e.g. crxemulator="") before
    // hydration. Scoped to this element only — it never masks child mismatches.
    <html lang="en" suppressHydrationWarning className={`${manrope.variable} ${dmSerif.variable} ${barlow.variable} ${barlowCondensed.variable} h-full antialiased${themeClass ? " " + themeClass : ""}`}>
      <body className="min-h-full bg-[var(--page-bg)] text-[var(--ink)]">
        <SiteBrandProvider site={site}>
          <ThemeProvider initialTheme={initialTheme}>
            {children}
            <Toaster richColors />
            <PdfLinkHandler />
            <VisitorCount />
          </ThemeProvider>
        </SiteBrandProvider>
      </body>
    </html>
  );
}
