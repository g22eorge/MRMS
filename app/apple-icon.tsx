import { ImageResponse } from "next/og";

import { DUUKA_MARK_SIZE, duukaMark } from "@/lib/brand/duuka-mark";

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
        <img src={duukaMark} alt="" width={96} height={(96 * DUUKA_MARK_SIZE.height) / DUUKA_MARK_SIZE.width} />
      </div>
    ),
    size,
  );
}
