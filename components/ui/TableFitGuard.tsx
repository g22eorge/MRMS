"use client";

import { useEffect, useRef } from "react";

/**
 * A pinned header only works by itself when the table does not scroll
 * sideways, so a pinned table clips instead. That is right while the columns
 * fit and wrong the day a long name or a narrower window makes them not fit:
 * the last column would be cut off with no way to reach it.
 *
 * This watches the table and, when it is wider than its space, marks the
 * scroller `data-wide`. The table then scrolls sideways again. A sideways
 * scroller stops the browser pinning the header to the page, so for a wide
 * table this also moves the header itself: it follows the page's scroll by
 * the `--dt-shift` the header cells are translated by. Nothing renders.
 */
export function TableFitGuard() {
  const marker = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const scroller = marker.current?.closest<HTMLElement>("[data-dt-scroller]");
    const table = scroller?.querySelector("table");
    if (!scroller || !table) return;

    // The page scrolls inside the nearest ancestor that scrolls down.
    let page: HTMLElement | null = scroller.parentElement;
    while (page && !/(auto|scroll)/.test(getComputedStyle(page).overflowY)) page = page.parentElement;

    let frame = 0;
    const follow = () => {
      frame = 0;
      const head = table.tHead;
      const pinned = scroller.dataset.wide === "true" && head && window.matchMedia("(min-width: 80rem)").matches;
      if (!pinned) {
        scroller.style.removeProperty("--dt-shift");
        return;
      }
      const top = page ? page.getBoundingClientRect().top : 0;
      // Never past the last row: the header stops with one row still showing.
      const lastRow = table.rows[table.rows.length - 1];
      const room = table.offsetHeight - head.offsetHeight - (lastRow ? lastRow.offsetHeight : 0);
      const shift = Math.max(0, Math.min(top - table.getBoundingClientRect().top, room));
      scroller.style.setProperty("--dt-shift", `${Math.round(shift)}px`);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(follow);
    };

    const check = () => {
      const wide = table.offsetWidth > scroller.clientWidth + 1;
      if ((scroller.dataset.wide === "true") !== wide) scroller.dataset.wide = wide ? "true" : "false";
      schedule();
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(scroller);
    observer.observe(table);
    const target: HTMLElement | Window = page ?? window;
    target.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      target.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return <span ref={marker} hidden />;
}
