import { ImageResponse } from "next/og";

import { EAGLE_LOCKUP_SIZE, eagleLockupDark } from "@/lib/brand/eagle-lockup";

// The picture a chat app or a social site shows beside a link to the repair
// shop's site (care). It says what the shop's own page says, in its colours
// (the --sf-* palette in app/globals.css): the price before the repair, and the
// three promises, with where to find the shop and how to reach it. The Duukar site has its own card (lib/brand/share-card.tsx).
const GROUND = "#0B0A08";
const BONE = "#EDE6D6";
const BONE_2 = "#DCD2BD";
const MUTED = "#8C8579";
const BRASS = "#C9962C";

// The same details as the shop's page (app/page.tsx, "Find us").
const PHONE = "0772 006 344";
const ADDRESS = "Shop L28, Nalubega Complex, 1st floor, Bombo Road, Kampala";
const LANDMARK = "Opposite Watoto Church";

const PROMISES: [string, string][] = [
  ["No fix, no fee", "Nothing to pay if it can't be fixed"],
  ["3-month warranty", "Parts and labour, except liquid damage"],
  ["Same-day quote", "Many repairs done within a week"],
];

export function careShareCard(size: { width: number; height: number }) {
  const logoHeight = 76;
  const logoWidth = Math.round((logoHeight * EAGLE_LOCKUP_SIZE.width) / EAGLE_LOCKUP_SIZE.height);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: GROUND,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "52px 80px 44px",
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "radial-gradient(760px 460px at 92% 0%, rgba(201,150,44,0.22), transparent 62%)",
          }}
        />
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 12, background: BRASS }} />

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- drawn into a picture by next/og, which takes a plain img */}
          <img src={eagleLockupDark} width={logoWidth} height={logoHeight} alt="" />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <div style={{ display: "flex", color: MUTED, fontSize: 17, letterSpacing: 4 }}>CALL OR WHATSAPP</div>
            <div style={{ display: "flex", marginTop: 4, color: BRASS, fontSize: 40, letterSpacing: 0.5 }}>{PHONE}</div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          {/* Two set lines: the card has one regular face (next/og's built-in), so size and colour carry the weight. */}
          <div style={{ display: "flex", flexDirection: "column", color: BONE, fontSize: 74, lineHeight: 1.04, letterSpacing: -2.2 }}>
            <div style={{ display: "flex" }}>You&apos;ll know the price</div>
            <div style={{ display: "flex" }}>
              <span style={{ color: BRASS }}>before</span>
              <span style={{ marginLeft: 22 }}>we open it.</span>
            </div>
          </div>
          <div style={{ display: "flex", marginTop: 16, color: BONE_2, fontSize: 26 }}>
            Phone, laptop, tablet and desktop repairs. Written quote first.
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", gap: 20 }}>
          {PROMISES.map(([term, detail]) => (
            <div
              key={term}
              style={{
                display: "flex",
                flexDirection: "column",
                flex: 1,
                padding: "14px 20px",
                borderTop: `3px solid ${BRASS}`,
                background: "rgba(237,230,214,0.05)",
              }}
            >
              <div style={{ display: "flex", color: BRASS, fontSize: 27 }}>{term}</div>
              <div style={{ display: "flex", marginTop: 6, color: BONE_2, fontSize: 19 }}>{detail}</div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", marginTop: 22, fontSize: 21 }}>
          {/* A map pin: a brass dot in a ring. */}
          <div style={{ display: "flex", width: 16, height: 16, borderRadius: 999, border: `4px solid ${BRASS}`, marginRight: 14 }} />
          <span style={{ color: BONE }}>{ADDRESS}</span>
          <span style={{ color: MUTED, marginLeft: 14 }}>{LANDMARK}</span>
        </div>
        </div>
      </div>
    ),
    size,
  );
}
