import { Document, Page, Rect, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import React from "react";

import { code128 } from "@/lib/inventory/code128";

export type ItemLabel = { name: string; code: string; price: string | null };
export type LabelPaper = "sheet" | "roll";

const MM = 72 / 25.4;
/** A4 sheet of 24 (3 across, 70 x 37 mm), or a label printer's 50 x 30 mm roll. */
const SHEET = { across: 3, down: 8, width: 70 * MM, height: 37 * MM };
const ROLL = { width: 50 * MM, height: 30 * MM };

const s = StyleSheet.create({
  sheet: { flexDirection: "row", flexWrap: "wrap", alignContent: "flex-start" },
  label: { paddingHorizontal: 8, paddingVertical: 5, alignItems: "center", justifyContent: "center" },
  name: { fontSize: 7.5, fontWeight: 700, textAlign: "center", maxLines: 2, textOverflow: "ellipsis", marginBottom: 3 },
  code: { fontSize: 7, marginTop: 2, letterSpacing: 0.6 },
  price: { fontSize: 10, fontWeight: 700, marginTop: 2 },
});

function Label({ label, width, height }: { label: ItemLabel; width: number; height: number }) {
  const barcode = code128(label.code);
  // Ten clear modules either side, which a scanner needs to find the start.
  const quiet = 10;
  const room = width - 16;
  const barHeight = height * 0.38;
  return (
    <View style={[s.label, { width, height }]} wrap={false}>
      <Text style={s.name}>{label.name}</Text>
      {barcode ? (
        <Svg width={room} height={barHeight} viewBox={`0 0 ${barcode.modules + quiet * 2} 100`} preserveAspectRatio="none">
          {barcode.bars.map((bar) => (
            <Rect key={bar.x} x={bar.x + quiet} y={0} width={bar.width} height={100} fill="#000" />
          ))}
        </Svg>
      ) : null}
      <Text style={s.code}>{label.code}</Text>
      {label.price ? <Text style={s.price}>{label.price}</Text> : null}
    </View>
  );
}

/** Labels to stick on items or shelves: name, barcode, code and price. */
export function ItemLabelsDocument({ labels, paper }: { labels: ItemLabel[]; paper: LabelPaper }) {
  if (paper === "roll") {
    return (
      <Document title="Labels">
        {labels.map((label, i) => (
          <Page key={i} size={[ROLL.width, ROLL.height]}>
            <Label label={label} width={ROLL.width} height={ROLL.height} />
          </Page>
        ))}
      </Document>
    );
  }
  const perPage = SHEET.across * SHEET.down;
  const pages = Array.from({ length: Math.ceil(labels.length / perPage) }, (_, i) => labels.slice(i * perPage, (i + 1) * perPage));
  return (
    <Document title="Labels">
      {pages.map((page, i) => (
        <Page key={i} size="A4" style={s.sheet}>
          {page.map((label, j) => (
            <Label key={j} label={label} width={SHEET.width} height={SHEET.height} />
          ))}
        </Page>
      ))}
    </Document>
  );
}
