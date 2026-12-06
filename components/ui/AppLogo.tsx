"use client";
/**
 * AppLogo — the ValuDuka logo, in the right colours for the current theme.
 *
 * The files in public/brand/ are cut tight to the artwork on a transparent
 * background, so a logo is exactly as tall as `height` and sits on whatever is
 * behind it. (The old files were the artwork centred in a wide blank canvas —
 * white on the light one — so a "48px" logo drew about 30px of logo in a white
 * box.)
 *
 * variant
 *   "lockup"  mark beside the name on two lines: bars (the sidebar)
 *   "stack"   mark above the name: sign-in pages, the phone header
 *   "mark"    the tag alone: where there is only room for a square
 *
 * AppLogo      follows the theme
 * AppLogoDark  always the version for dark surfaces (sign-in pages)
 */
import Image from "next/image";
import { useEffect, useState } from "react";
import { useTheme } from "@/components/layout/ThemeProvider";

export type LogoVariant = "lockup" | "stack" | "mark";

/** Pixel size of each file; the ratio sets the width for a given height. */
const SIZE: Record<LogoVariant, { width: number; height: number }> = {
  lockup: { width: 1850, height: 448 },
  stack: { width: 2340, height: 692 },
  mark: { width: 368, height: 300 },
};

type Props = {
  height?: number;
  variant?: LogoVariant;
  className?: string;
  priority?: boolean;
};

function LogoImage({ tone, height = 40, variant = "stack", className = "", priority = false }: Props & { tone: "light" | "dark" }) {
  const size = SIZE[variant];
  const width = Math.round((height * size.width) / size.height);
  return (
    <Image
      src={`/brand/valuduka-${variant}-${tone}.png`}
      alt="ValuDuka"
      width={width}
      height={height}
      className={className}
      style={{ width, height }}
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
