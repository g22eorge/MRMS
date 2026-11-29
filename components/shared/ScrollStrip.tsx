"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A horizontally scrolling strip of tabs or chips.
 *
 * On a phone a section's tabs are wider than the screen. Without a cue the
 * last visible tab was simply cut ("Delive", "Purchase O") and the current one
 * could be off-screen entirely. This scrolls the current item
 * (aria-current="page") into view on load and fades whichever edge has more
 * to scroll to.
 */
export function ScrollStrip({
  children,
  className = "",
  label,
}: {
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const [fade, setFade] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const current = el.querySelector<HTMLElement>('[aria-current="page"]');
    if (current) {
      const target = current.offsetLeft - (el.clientWidth - current.offsetWidth) / 2;
      el.scrollLeft = Math.max(0, target);
    }
    const update = () => {
      setFade({
        left: el.scrollLeft > 4,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
      });
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  const mask =
    fade.left && fade.right
      ? "linear-gradient(to right, transparent, #000 28px, #000 calc(100% - 28px), transparent)"
      : fade.right
        ? "linear-gradient(to right, #000 calc(100% - 28px), transparent)"
        : fade.left
          ? "linear-gradient(to right, transparent, #000 28px)"
          : undefined;

  return (
    <nav
      ref={ref}
      aria-label={label}
      className={`overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
      style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
    >
      {children}
    </nav>
  );
}
