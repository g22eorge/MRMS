"use client";

import { useEffect } from "react";

import { addressAliases } from "@/lib/routing/address-alias";

/** Replaces one part of the address in place: no reload, no new history entry. */
export function SwapAddress({ from, to }: { from: string; to: string }) {
  useEffect(() => {
    const parts = window.location.pathname.split("/");
    const at = parts.indexOf(from);
    if (at < 0) return;
    parts[at] = encodeURIComponent(to);
    addressAliases.set(parts.join("/"), window.location.pathname);
    window.history.replaceState(null, "", parts.join("/") + window.location.search + window.location.hash);
  }, [from, to]);
  return null;
}
