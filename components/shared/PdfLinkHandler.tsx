"use client";

import { useEffect, useRef, useState } from "react";

import { downloadPdfFile, fetchPdf, isPdfRoute, isPrintPageRoute, isStandaloneApp, sharePdfFile } from "@/lib/pdf/client-pdf";

/**
 * Every document link in the app, made to work from an iPhone home screen.
 *
 * There are some fifty PDF links and buttons; this catches them in one place
 * instead of changing each. In a browser tab nothing changes. In the
 * home-screen app a tap fetches the PDF with the app's own sign-in and opens
 * the share sheet with the file, from which it can be saved, printed or sent.
 *
 * Other components ask for the same thing with `requestPdf(href)`.
 */

const EVENT = "mrms:pdf";
type Request = { href: string; share: boolean };

/** Fetch a document PDF and offer it as a file. `share` forces the share sheet even in a browser tab. */
export function requestPdf(href: string, options: { share?: boolean } = {}): void {
  window.dispatchEvent(new CustomEvent<Request>(EVENT, { detail: { href, share: options.share ?? false } }));
}

type State =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "ready"; file: File }
  | { phase: "error"; message: string };

export function PdfLinkHandler() {
  const [state, setState] = useState<State>({ phase: "idle" });
  const busy = useRef(false);

  useEffect(() => {
    async function handle({ href, share }: Request) {
      if (busy.current) return;
      busy.current = true;
      setState({ phase: "loading" });
      try {
        const fetched = await fetchPdf(href);
        if (!fetched.ok) {
          setState({ phase: "error", message: fetched.error });
          return;
        }
        // A download button in a browser tab stays a download.
        if (!share && !isStandaloneApp()) {
          downloadPdfFile(fetched.file);
          setState({ phase: "idle" });
          return;
        }
        const outcome = await sharePdfFile(fetched.file);
        if (outcome === "shared" || outcome === "cancelled") setState({ phase: "idle" });
        else if (outcome === "needs-tap") setState({ phase: "ready", file: fetched.file });
        else if (share) setState({ phase: "ready", file: fetched.file });
        else {
          downloadPdfFile(fetched.file);
          setState({ phase: "idle" });
        }
      } finally {
        busy.current = false;
      }
    }

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.hasAttribute("download") || anchor.dataset.pdfNative !== undefined) return;
      if (!isStandaloneApp()) return;
      if (isPrintPageRoute(anchor.href, window.location.origin)) {
        if (anchor.target !== "_blank") return;
        event.preventDefault();
        event.stopImmediatePropagation();
        window.location.assign(anchor.href);
        return;
      }
      if (!isPdfRoute(anchor.href, window.location.origin)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      void handle({ href: anchor.href, share: false });
    };
    const onRequest = (event: Event) => {
      const detail = (event as CustomEvent<Request>).detail;
      if (detail?.href) void handle(detail);
    };

    // Capture, on window: ahead of Next's <Link>, which would otherwise try a
    // client-side navigation to a PDF.
    window.addEventListener("click", onClick, true);
    window.addEventListener(EVENT, onRequest);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener(EVENT, onRequest);
    };
  }, []);

  if (state.phase === "idle") return null;
  const close = () => setState({ phase: "idle" });

  return (
    <div className="fixed inset-x-0 bottom-0 z-[120] flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" role="status" aria-live="polite">
      <div className="flex w-full max-w-md items-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[0.875rem] text-[var(--ink)] shadow-2xl">
        {state.phase === "loading" ? (
          <p className="flex-1">Preparing file…</p>
        ) : state.phase === "error" ? (
          <>
            <p className="flex-1 text-red-500">{state.message}</p>
            <button type="button" onClick={close} className="rounded-lg border border-[var(--line)] px-3 py-1.5 font-semibold">Close</button>
          </>
        ) : (
          <>
            <p className="min-w-0 flex-1 truncate">{state.file.name}</p>
            <button
              type="button"
              onClick={async () => {
                const outcome = await sharePdfFile(state.file);
                if (outcome === "unsupported") downloadPdfFile(state.file);
                if (outcome !== "needs-tap") close();
              }}
              className="btn-premium rounded-lg px-3 py-1.5 font-semibold text-white"
            >
              Save or share
            </button>
            <button type="button" onClick={close} aria-label="Close" className="rounded-lg px-2 py-1.5 text-[var(--ink-muted)]">✕</button>
          </>
        )}
      </div>
    </div>
  );
}
