"use client";

import { useReloadIfStaleDeploy } from "@/components/page-state/stale-deploy";
import { useReportCrash } from "@/lib/client-crash";

/**
 * The last resort, when the frame every page shares has crashed. It replaces
 * the whole document, so the app's own styles may not be there.
 */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useReloadIfStaleDeploy(error);
  useReportCrash(error);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "sans-serif", background: "#0d0d0d", color: "#f5f5f5" }}>
        <div style={{ textAlign: "center", padding: 24 }}>
          <h1 style={{ fontSize: 18, margin: "0 0 16px" }}>Something went wrong</h1>
          <button type="button" onClick={reset} style={{ background: "#C9A227", color: "#000", border: 0, borderRadius: 8, padding: "10px 20px", fontWeight: 700, fontSize: 14 }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
