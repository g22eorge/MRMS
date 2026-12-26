// Draws the Duukar logo files. Run from the repo root so "sharp" resolves:
//   node <this file> <outDir>
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(process.cwd() + "/");
const sharp = require("sharp");
const out = process.argv[2];
// Two golds: a deeper one holds against paper, a brighter one against black.
const GOLD = { light: "#B98424", dark: "#EBB04B" };
const INK = { light: "#14171C", dark: "#F4F6FA" };

// Letters: one stroke weight, wide, cut flat at the cap line and the base line.
const H = 100, W = 26; // cap height, stroke weight
const letter = {
  V: { w: 128, d: `M-10,-18 L64,${H - 2} L138,-18`, join: "miter" },
  A: { w: 128, d: `M-10,${H + 18} L64,2 L138,${H + 18}`, join: "miter", tri: true },
  L: { w: 96, d: `M${W / 2},-10 V${H - W / 2} H110` },
  U: { w: 124, d: `M${W / 2},-10 V${H - W / 2 - 30} a30,30 0 0 0 30,30 H${124 - W / 2 - 30} a30,30 0 0 0 30,-30 V-10` },
  D: { w: 124, d: `M${W / 2},${W / 2} H${124 - W / 2 - 37} a37,37 0 0 1 37,37 a37,37 0 0 1 -37,37 H${W / 2} Z`.replace("a37,37 0 0 1 37,37 a37,37 0 0 1 -37,37", `a37,${H / 2 - W / 2} 0 0 1 0,${H - W}`), join: "miter" },
  // R: the D's top half as its bowl, and a leg cut flat at the base line.
  R: { w: 128, d: `M${W / 2},${H + 10} V${W / 2} H${128 - W / 2 - 32} a32,26 0 0 1 0,52 H${W / 2} M58,${W / 2 + 52} L134,${H + 26}`, join: "miter" },
  K: { w: 132, d: `M${W / 2},-10 V${H + 10} M124,-14 L${W / 2 + 22},${H / 2} L124,${H + 14}`, join: "miter" },
};
const GAP = 22;

function word(text, colourAt, triAt) {
  const PAD = 16;
  let x = PAD, body = "";
  [...text].forEach((ch, i) => {
    const g = letter[ch];
    const c = colourAt(i);
    body += `<g transform="translate(${x},0)"><path d="${g.d}" fill="none" stroke="${c}" stroke-width="${W}" stroke-linejoin="${g.join ?? "round"}" stroke-miterlimit="8"/>`;
    if (g.tri) body += `<path d="M64,${H - 44} L${64 + 21},${H} L${64 - 21},${H} Z" fill="${triAt(i)}"/>`;
    body += `</g>`;
    x += g.w + GAP;
  });
  return { w: x - GAP + PAD, body: `<g clip-path="url(#caps)">${body}</g>` };
}

// The mark: the Duukar D (redrawn 2026-12-26). The bowl is one even stroke, 44
// thick, round a true half circle. Its two ends are cut at the slope of the
// gold bar, and the bar stands 22 clear of the bowl on every side, so the D
// still reads at 16 pixels and in one colour.
const PAGE = { light: "#FFFFFF", dark: "#0F1115" };
function mark(tone) {
  const w = 232, h = 180;
  const body =
    `<path d="M46,0 H142 A90,90 0 0 1 142,180 H78 L106.16,136 H142 A46,46 0 0 0 142,44 H74.16 Z" fill="${INK[tone]}"/>` +
    `<path d="M72.96,66 H128.96 L56,180 H0 Z" fill="${GOLD[tone]}"/>`;
  return { w, h, body };
}

function svg(w, h, inner, bg) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><clipPath id="caps"><rect x="-20" y="0" width="4000" height="${H}"/></clipPath></defs>${bg ?? ""}${inner}</svg>`;
}

const files = {};
for (const tone of ["light", "dark"]) {
  const ink = INK[tone];
  // The name in ink, with the gold triangle inside the A, as Duuka ProMax had it.
  const wd = word("DUUKAR", () => ink, () => GOLD[tone]);
  const mk = mark(tone);
  // lockup: the mark beside the name on one line, the name centred on the mark
  { const mh = 140, s = mh / mk.h, gap = 36, w = Math.ceil(mk.w * s + gap + wd.w), h = mh;
    files[`duukar-lockup-${tone}`] = { w, h, svg: svg(w, h, `<g transform="scale(${s})">${mk.body}</g><g transform="translate(${mk.w * s + gap},${(mh - H) / 2})">${wd.body}</g>`) }; }
  // stack: mark above the name
  { const mh = 190, s = mh / mk.h, gap = 56; const w = Math.ceil(wd.w), h = Math.ceil(mh + gap + H);
    files[`duukar-stack-${tone}`] = { w, h, svg: svg(w, h, `<g transform="translate(${(w - mk.w * s) / 2},0) scale(${s})">${mk.body}</g><g transform="translate(0,${mh + gap})">${wd.body}</g>`) }; }
  files[`duukar-mark-${tone}`] = { w: mk.w, h: mk.h, svg: svg(mk.w, mk.h, mk.body) };
}
// browser-tab icon: the D on a dark tile, as the Duuka icon was.
{ const S = 64, mk = mark("dark"), s = 52 / mk.w;
  files["duukar-icon-64"] = { w: S, h: S, scale: 1, svg: svg(S, S, `<rect width="${S}" height="${S}" rx="14" fill="${PAGE.dark}"/><g transform="translate(${(S - mk.w * s) / 2},${(S - mk.h * s) / 2}) scale(${s})">${mk.body}</g>`) }; }

const sizes = {};
for (const [name, f] of Object.entries(files)) {
  const scale = f.scale ?? 2;
  const png = await sharp(Buffer.from(f.svg), { density: 72 * scale }).png({ compressionLevel: 9 }).toBuffer();
  fs.writeFileSync(`${out}/${name}.png`, png);
  fs.writeFileSync(`${out}/${name}.svg`, f.svg);
  const m = await sharp(png).metadata();
  sizes[name] = { width: m.width, height: m.height };
}
console.log(JSON.stringify(sizes, null, 1));
