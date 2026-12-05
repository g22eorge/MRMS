"use client";

import { useParams, usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { addressAliases } from "@/lib/routing/address-alias";

/**
 * Shows `to` in the address bar in place of one part of the address: no
 * reload, no new history entry.
 *
 * The router is deliberately not told. It tracks the address the page was
 * loaded at, and its page tree is keyed by that address. When it was told of
 * the swap (a plain history.replaceState, which the router listens to), its
 * address and its tree disagreed, and the first save or refresh afterwards
 * loaded the page as a different one: everything was rebuilt, open sections
 * closed and half-typed text was lost. So the swap is written past the router,
 * and written again whenever the router puts its own address back.
 */
export function SwapAddress({ from, to }: { from: string; to: string }) {
  const shown = useParams()?.id;
  // Read so this runs again whenever the router's address changes.
  const routerPath = usePathname();
  useSearchParams();

  // Bumped to run the swap again when nothing this component reads changed.
  const [, again] = useState(0);

  // A link to a place on the same page (#notes) changes only the hash: the
  // router writes its own address back, and none of the values above change.
  // Run the swap once more after any such click.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link || !(link.getAttribute("href") ?? "").includes("#")) return;
      clearTimeout(timer);
      timer = setTimeout(() => again((n) => n + 1), 80);
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const target = encodeURIComponent(to);
    const rest = window.location.search + window.location.hash;

    // Back or Forward to a swapped address hands the router that address with
    // the tree of the old one: the disagreement described above. Give it the
    // address its tree was loaded at; the swap below then runs on the next pass.
    if (typeof shown === "string" && shown !== to) {
      const routerParts = (routerPath ?? "").split("/");
      const at = routerParts.indexOf(target);
      if (at >= 0 && !routerParts.includes(shown)) {
        routerParts[at] = shown;
        window.history.replaceState(null, "", routerParts.join("/") + rest);
        return;
      }
    }

    const parts = window.location.pathname.split("/");
    // The address holds either the id or a reference a link was built with
    // (which may still carry the company name); both become `to`.
    let at = parts.indexOf(from);
    if (at < 0 && typeof shown === "string") at = parts.indexOf(shown);
    if (at < 0 || parts[at] === target) return;
    parts[at] = target;
    addressAliases.set(parts.join("/"), window.location.pathname);
    // History.prototype, not window.history: the router wraps the latter.
    // The entry keeps its state, which is where the router stores its tree.
    History.prototype.replaceState.call(window.history, window.history.state, "", parts.join("/") + rest);
  });
  return null;
}
