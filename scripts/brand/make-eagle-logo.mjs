// Makes the Eagle Info Solutions logo files the care site shows in the app,
// from public/eagle-info-logo-doc.png (dark ink on transparent). Run from the
// repo root so "sharp" resolves:
//   node scripts/brand/make-eagle-logo.mjs
import { createRequire } from "node:module";
const require = createRequire(process.cwd() + "/");
const sharp = require("sharp");
const src = "public/eagle-info-logo-doc.png";
// The source carries a soft grey halo (a drop shadow baked into the edges),
// which reads as a smudge at small sizes. Flatten every pixel to one ink and
// steepen the edge so only the letterforms remain, then colour per tone.
const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const edge = (a) => Math.max(0, Math.min(255, Math.round(((a - 96) * 255) / (224 - 96))));
for (const [tone, rgb] of [["light", [0x0f, 0x17, 0x2a]], ["dark", [0xec, 0xef, 0xf5]]]) {
  const out = Buffer.from(data);
  for (let i = 0; i < out.length; i += 4) { out[i] = rgb[0]; out[i + 1] = rgb[1]; out[i + 2] = rgb[2]; out[i + 3] = edge(data[i + 3]); }
  await sharp(out, { raw: info }).png({ compressionLevel: 9 }).toFile(`public/brand/eagle-lockup-${tone}.png`);
}
console.log(info.width, info.height);
