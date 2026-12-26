"use client";
/**
 * AppLogo — the Duukar logo, in the right colours for the current theme.
 *
 * The files in public/brand/ are cut tight to the artwork on a transparent
 * background, so a logo is exactly as tall as `height` and sits on whatever is
 * behind it. (The old files were the artwork centred in a wide blank canvas —
 * white on the light one — so a "48px" logo drew about 30px of logo in a white
 * box.)
 *
 * variant
 *   "lockup"  mark beside the name on one line: bars (the sidebar)
 *   "stack"   mark above the name: sign-in pages, the phone header
 *   "mark"    the D alone: where there is only room for a square
 *
 * AppLogo      follows the theme
 * AppLogoDark  always the version for dark surfaces
 * AppLogoLight always the version for light surfaces (sign-in pages)
 */
import Image from "next/image";
import { useEffect, useState } from "react";
import { useTheme } from "@/components/layout/ThemeProvider";
import { useSite } from "@/components/layout/SiteBrand";
import { LOGO_VERSION } from "@/lib/brand/icon-version";

export type LogoVariant = "lockup" | "stack" | "mark";

/** Pixel size of each file; the ratio sets the width for a given height. */
const SIZE: Record<LogoVariant, { width: number; height: number }> = {
  lockup: { width: 2238, height: 280 },
  stack: { width: 1804, height: 692 },
  mark: { width: 464, height: 360 },
};

type Props = {
  height?: number;
  variant?: LogoVariant;
  className?: string;
  priority?: boolean;
};

/** Eagle Info Solutions' badge and name, for the care site (scripts/brand/make-eagle-logo.mjs). */
const EAGLE_SIZE = { width: 1200, height: 208 };

function LogoImage({ tone, height = 40, variant = "stack", className = "", priority = false }: Props & { tone: "light" | "dark" }) {
  const site = useSite();
  if (site === "care") {
    // One wordmark for every arrangement, set a little taller than the Duukar
    // lockup would be so its two lines stay readable.
    const h = Math.round(height * 1.5);
    const w = Math.round((h * EAGLE_SIZE.width) / EAGLE_SIZE.height);
    return (
      <Image
        src={`/brand/eagle-lockup-${tone}.png?v=${LOGO_VERSION}`}
        alt="Eagle Info Solutions"
        width={w}
        height={h}
        className={className}
        style={{ width: w, height: h, maxWidth: "100%", objectFit: "contain", objectPosition: "left center" }}
        priority={priority}
      />
    );
  }
  const size = SIZE[variant];
  const width = Math.round((height * size.width) / size.height);
  return (
    <Image
      src={`/brand/duukar-${variant}-${tone}.png?v=${LOGO_VERSION}`}
      alt="Duukar"
      width={width}
      height={height}
      className={className}
      style={{ width, height, maxWidth: "100%", objectFit: "contain", objectPosition: "left center" }}
      priority={priority}
    />
  );
}

export function AppLogo(props: Props) {
  const { theme } = useTheme();

  // Initialise from the cookie-derived theme so SSR and first paint match
  // (no flash for users who have explicitly picked a theme). Both black+gold
  // and navy are dark themes and use the dark logo.
  const [isDark, setIsDark] = useState(theme === "blackgold" || theme === "navy");

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const calc = () =>
      setIsDark(theme === "blackgold" || theme === "navy" || (theme === "system" && mq.matches));
    calc();
    mq.addEventListener("change", calc);
    return () => mq.removeEventListener("change", calc);
  }, [theme]);

  return <LogoImage {...props} tone={isDark ? "dark" : "light"} />;
}

/** For surfaces that are always dark (auth pages, dark hero panels). */
export function AppLogoDark(props: Props) {
  return <LogoImage {...props} tone="dark" />;
}

/** For surfaces that are always light (the sign-in pages, on the landing's paper). */
export function AppLogoLight(props: Props) {
  return <LogoImage {...props} tone="light" />;
}
