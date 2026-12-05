"use client";

import { useEffect, useRef } from "react";

/**
 * A pinned header only works when the table does not scroll sideways, so a
 * pinned table clips instead. That is right while the columns fit and wrong
 * the day a long name or a narrower window makes them not fit: the last
 * column would be cut off with no way to reach it.
 *
 * This watches the table and, when it is wider than its space, marks the
 * scroller `data-wide`. The table then scrolls sideways again and the header
 * lets go. Nothing renders.
 */
export function TableFitGuard() {
  const marker = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const scroller = marker.current?.closest<HTMLElement>("[data-dt-scroller]");
    const table = scroller?.querySelector("table");
    if (!scroller || !table) return;
    const check = () => {
      const wide = table.offsetWidth > scroller.clientWidth + 1;
      if ((scroller.dataset.wide === "true") !== wide) scroller.dataset.wide = wide ? "true" : "false";
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(scroller);
    observer.observe(table);
    return () => observer.disconnect();
  }, []);

  return <span ref={marker} hidden />;
}
