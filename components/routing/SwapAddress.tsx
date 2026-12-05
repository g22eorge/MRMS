"use client";

import { useParams } from "next/navigation";
import { useEffect } from "react";

import { addressAliases } from "@/lib/routing/address-alias";

/** Replaces one part of the address in place: no reload, no new history entry. */
export function SwapAddress({ from, to }: { from: string; to: string }) {
  const shown = useParams()?.id;
  useEffect(() => {
    const parts = window.location.pathname.split("/");
    // The address holds either the id or a reference a link was built with
    // (which may still carry the company name); both become `to`.
    let at = parts.indexOf(from);
    if (at < 0 && typeof shown === "string") at = parts.indexOf(shown);
    if (at < 0 || parts[at] === encodeURIComponent(to)) return;
    parts[at] = encodeURIComponent(to);
    addressAliases.set(parts.join("/"), window.location.pathname);
    window.history.replaceState(null, "", parts.join("/") + window.location.search + window.location.hash);
  }, [from, to, shown]);
  return null;
}
