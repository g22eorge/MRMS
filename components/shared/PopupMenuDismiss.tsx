"use client";

import { useEffect } from "react";

/**
 * Closes pop-up menus built on <details>: a browser opens and closes one only
 * from its own summary, so without this a menu stayed open after a click
 * elsewhere. Mark the menu `<details data-popup-menu>`; this then closes it
 * on a click outside it, on Escape, and when a link inside it is chosen.
 *
 * Mounted once in the app layout, so server-rendered pages get it too.
 * Inline fold-outs (a plain <details>) are left alone.
 */
export function PopupMenuDismiss() {
  useEffect(() => {
    const openMenus = () =>
      Array.from(document.querySelectorAll<HTMLDetailsElement>("details[data-popup-menu][open]"));

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target instanceof Node ? e.target : null;
      for (const menu of openMenus()) {
        if (!target || !menu.contains(target)) menu.open = false;
      }
    };

    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      const menu = link?.closest<HTMLDetailsElement>("details[data-popup-menu][open]");
      if (menu) menu.open = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      for (const menu of openMenus()) {
        const hadFocus = menu.contains(document.activeElement);
        menu.open = false;
        if (hadFocus) menu.querySelector("summary")?.focus();
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return null;
}
