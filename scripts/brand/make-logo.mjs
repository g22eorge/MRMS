// Draws the ValuDuka logo files. Run from the repo root so "sharp" resolves:
//   node <this file> <outDir>
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(process.cwd() + "/");
const sharp = require("sharp");
const out = process.argv[2];
const GOLD = "#A4803F";
const INK = { light: "#14171C", dark: "#ECEFF5" };

// Letters: one stroke weight, wide, cut flat at the cap line and the base line.
const H = 100, W = 26; // cap height, stroke weight
const letter = {
  V: { w: 128, d: `M-10,-18 L64,${H - 2} L138,-18`, join: "miter" },
  A: { w: 128, d: `M-10,${H + 18} L64,2 L138,${H + 18}`, join: "miter", tri: true },
  L: { w: 96, d: `M${W / 2},-10 V${H - W / 2} H110` },
  U: { w: 124, d: `M${W / 2},-10 V${H - W / 2 - 30} a30,30 0 0 0 30,30 H${124 - W / 2 - 30} a30,30 0 0 0 30,-30 V-10` },
  D: { w: 124, d: `M${W / 2},${W / 2} H${124 - W / 2 - 37} a37,37 0 0 1 37,37 a37,37 0 0 1 -37,37 H${W / 2} Z`.replace("a37,37 0 0 1 37,37 a37,37 0 0 1 -37,37", `a37,${H / 2 - W / 2} 0 0 1 0,${H - W}`), join: "miter" },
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

// The mark: a gold price tag with the V cut out of it, so the page shows
// through the letter and the string hole.
const PAGE = { light: "#FFFFFF", dark: "#0F1115" };
function mark(ink) {
  const page = ink === INK.light ? PAGE.light : PAGE.dark;
  const w = 184, h = 150;
  const body =
    `<path d="M52,0 H168 a16,16 0 0 1 16,16 V134 a16,16 0 0 1 -16,16 H52 L0,75 Z" fill="${GOLD}"/>` +
    `<circle cx="42" cy="75" r="10" fill="${page}"/>` +
    `<path d="M82,40 L113,112 L144,40" fill="none" stroke="${page}" stroke-width="22" stroke-linejoin="miter"/>`;
  return { w, h, body };
}

function svg(w, h, inner, bg) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><clipPath id="caps"><rect x="-20" y="0" width="4000" height="${H}"/></clipPath></defs>${bg ?? ""}${inner}</svg>`;
}

const files = {};
for (const tone of ["light", "dark"]) {
  const ink = INK[tone];
  const wd = word("VALUDUKA", (i) => (i < 4 ? ink : GOLD), (i) => (i < 4 ? GOLD : ink));
  const mk = mark(ink);
  // lockup: mark beside the name, the name on two lines so it fits a sidebar
  { const top = word("VALU", () => ink, () => GOLD), bottom = word("DUKA", () => GOLD, () => ink);
    const lineGap = 24, h = H * 2 + lineGap, s = h / mk.h, gap = 44;
    const w = Math.ceil(mk.w * s + gap + Math.max(top.w, bottom.w));
    files[`valuduka-lockup-${tone}`] = { w, h, svg: svg(w, h, `<g transform="scale(${s})">${mk.body}</g><g transform="translate(${mk.w * s + gap},0)">${top.body}</g><g transform="translate(${mk.w * s + gap},${H + lineGap})">${bottom.body}</g>`) }; }
  // stack: mark above the name
  { const mh = 190, s = mh / mk.h, gap = 56; const w = Math.ceil(wd.w), h = Math.ceil(mh + gap + H);
    files[`valuduka-stack-${tone}`] = { w, h, svg: svg(w, h, `<g transform="translate(${(w - mk.w * s) / 2},0) scale(${s})">${mk.body}</g><g transform="translate(0,${mh + gap})">${wd.body}</g>`) }; }
  files[`valuduka-mark-${tone}`] = { w: mk.w, h: mk.h, svg: svg(mk.w, mk.h, mk.body) };
}
// browser-tab icon: at 16 pixels the tag's point and hole blur, so the tab
// gets the V alone on a gold square.
{ const S = 64;
  files["valuduka-icon-64"] = { w: S, h: S, scale: 1, svg: svg(S, S, `<rect width="${S}" height="${S}" rx="14" fill="${GOLD}"/><path d="M17,17 L32,49 L47,17" fill="none" stroke="${PAGE.dark}" stroke-width="10" stroke-linejoin="miter"/>`) }; }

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
