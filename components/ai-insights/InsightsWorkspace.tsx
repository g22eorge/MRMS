"use client";

import type { ReactNode } from "react";

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";

/**
 * The Insights layout: figures on one side, the question card on the other.
 *
 * Side by side, the question card stays put while the figures scroll on their
 * own, so the number being asked about stays in view. The split is draggable
 * because the right ratio depends on whether you are reading or asking.
 *
 * Below the xl breakpoint this is a plain stack with the question card first,
 * since asking is what the page is for: dragging a divider is a pointer
 * gesture, and on a phone it steals the scroll.
 */
export function InsightsWorkspace({
  figures,
  copilot,
}: {
  figures: ReactNode;
  copilot: ReactNode;
}) {
  return (
    <>
      {/* Small and medium screens: one column, question card first. */}
      <div className="min-w-0 space-y-4 xl:hidden">
        {copilot}
        {figures}
      </div>

      {/* Desktop: draggable split, each side scrolling on its own.
          The ratio is not persisted between visits. v4 does that through the
          useDefaultLayout hook with a storage implementation, which needs care
          around server rendering — worth adding deliberately rather than
          bolting on here unverified. */}
      <div className="hidden h-[calc(100vh-11rem)] xl:block">
        <ResizablePanelGroup
          orientation="horizontal"
          // No height class here: the library sets height:100% inline on the
          // group, and an inline style beats a class — so h-* on this element
          // is silently ignored. The height lives on the wrapper above, which
          // is what that 100% then resolves against. Without it the group
          // takes its height from the left column's content (measured at
          // 1284px against a 720px window) and the composer lands below the
          // fold.
          className="items-stretch"
        >
          <ResizablePanel defaultSize="62%" minSize="40%" className="min-w-0">
            <div className="h-full overflow-y-auto pr-1">
              <div className="space-y-4">{figures}</div>
            </div>
          </ResizablePanel>

          <ResizableHandle withHandle />

          <ResizablePanel defaultSize="38%" minSize="24%" className="min-w-0">
            {/* pl-1 keeps the card off the divider's hit area. */}
            <div className="h-full overflow-y-auto pl-1">{copilot}</div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </>
  );
}
