/**
 * A logo on a white plate, for templates whose header is a dark or coloured
 * band. Most logos are dark artwork, wider than tall: straight on the band
 * they vanish, and in a square box they are squashed.
 */
import { Image, View } from "@react-pdf/renderer";

export function LogoPlate({ src, width = 88, height = 28, marginRight = 12, marginBottom = 0 }: {
  src?: string | null;
  width?: number;
  height?: number;
  marginRight?: number;
  marginBottom?: number;
}) {
  if (!src) return null;
  return (
    <View style={{ backgroundColor: "#ffffff", borderRadius: 5, paddingHorizontal: 6, paddingVertical: 5, marginRight, marginBottom, alignSelf: "flex-start" }}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt prop. */}
      <Image src={src} style={{ width, height, objectFit: "contain" }} />
    </View>
  );
}
