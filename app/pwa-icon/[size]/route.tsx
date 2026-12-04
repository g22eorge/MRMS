import { ImageResponse } from "next/og";

import { DUUKA_MARK_SIZE, duukaMark } from "@/lib/brand/duuka-mark";

// Home-screen icons for the web app manifest: the Duuka mark on the dark tile,
// kept inside the middle of the square so a round or squircle mask never cuts it.
const SIZES = new Set([192, 512]);

export async function GET(_request: Request, ctx: { params: Promise<{ size: string }> }) {
  const { size: raw } = await ctx.params;
  const size = Number(raw);
  if (!SIZES.has(size)) return new Response("Not found", { status: 404 });

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: "#0F1115", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={duukaMark} alt="" width={size * 0.5} height={(size * 0.5 * DUUKA_MARK_SIZE.height) / DUUKA_MARK_SIZE.width} />
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=604800, immutable" } },
  );
}
