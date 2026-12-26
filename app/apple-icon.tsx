import { ImageResponse } from "next/og";

import { BRAND_MARK_SIZE, brandMark } from "@/lib/brand/mark";

export const size = {
  width: 180,
  height: 180,
};

export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: "#0F1115",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <img src={brandMark} alt="" width={108} height={(108 * BRAND_MARK_SIZE.height) / BRAND_MARK_SIZE.width} />
      </div>
    ),
    size,
  );
}
