import { ImageResponse } from "next/og";

import { BRAND_MARK_SIZE, brandMark } from "@/lib/brand/mark";

// The picture a chat app or a social site shows beside a link to the ValuDuka
// site. The repair shop's own site keeps its own card (app/opengraph-image.tsx).
export function valuDukaShareCard(size: { width: number; height: number }) {
  const markHeight = 150;
  const markWidth = Math.round((markHeight * BRAND_MARK_SIZE.width) / BRAND_MARK_SIZE.height);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: "#0F1115",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 96,
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "radial-gradient(800px 480px at 88% 12%, rgba(164,128,63,0.30), transparent 62%)",
          }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 36 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- drawn into a picture by next/og, which takes a plain img */}
          <img src={brandMark} width={markWidth} height={markHeight} alt="" />
          <div style={{ display: "flex", fontSize: 112, fontWeight: 800, letterSpacing: -2 }}>
            <span style={{ color: "#ECEFF5" }}>Valu</span>
            <span style={{ color: "#A4803F" }}>Duka</span>
          </div>
        </div>
        <div style={{ display: "flex", marginTop: 56, color: "#ECEFF5", fontSize: 56, fontWeight: 700, lineHeight: 1.1 }}>
          Run everything from one workspace.
        </div>
        <div style={{ display: "flex", marginTop: 22, color: "rgba(236,239,245,0.72)", fontSize: 30, lineHeight: 1.35 }}>
          Sell, stock, invoice and get paid, all in one place.
        </div>
      </div>
    ),
    size,
  );
}
