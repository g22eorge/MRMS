"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { sendCount, type CountedEvent } from "@/lib/visitor-count";

/** Counts each public page opened. Which address, which pages and what is sent: lib/visitor-count.ts. */
export function VisitorCount() {
  const pathname = usePathname();
  useEffect(() => sendCount(), [pathname]);
  return null;
}

/** Counts one event when the part of the page holding it is shown. */
export function CountWhenShown({ event }: { event: CountedEvent }) {
  useEffect(() => sendCount(event), [event]);
  return null;
}
