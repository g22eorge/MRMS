// Draws every Eagle Info Solutions logo file care shows, from the vector
// originals in scripts/brand/eagle/. Run from the repo root so "sharp" resolves:
//   node scripts/brand/make-eagle-logo.mjs
//
// lockup-light / -dark   badge and name, for light and dark screens (AppLogo)
// lockup-paper           badge and name in dark gold and black, for documents
// badge                  the badge alone, for care's own home page
// small                  the eagle's head alone: the badge blurs under 48px
// app-icon               the badge on a full black square, kept inside the
//                        middle 80% so Android's round mask never cuts it
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(process.cwd() + "/");
const sharp = require("sharp");

const LOCKUP = { width: 1200, height: 208 }; // AppLogo's EAGLE_SIZE
const src = (name) => `scripts/brand/eagle/${name}.svg`;
const draw = (name, width) => sharp(src(name), { density: 300 }).resize({ width }).png({ compressionLevel: 9 });

for (const tone of ["light", "dark"]) {
  await sharp(src(`lockup-${tone}`), { density: 300 }).resize({ ...LOCKUP, fit: "fill" }).png({ compressionLevel: 9 })
    .toFile(`public/brand/eagle-lockup-${tone}.png`);
}
await sharp(src("lockup-paper"), { density: 300 }).resize({ ...LOCKUP, fit: "fill" }).png({ compressionLevel: 9 })
  .toFile("public/eagle-info-logo-doc.png");
await draw("badge", 448).toFile("public/eagle-info-logo-icon.png");
await draw("small", 64).toFile("public/brand/eagle-icon-64.png");
for (const size of [180, 192, 512]) await draw("app-icon", size).toFile(`public/brand/eagle-app-icon-${size}.png`);

// The name on a black plate, 1024 x 410: the last fallback for documents.
await sharp({ create: { width: 1024, height: 410, channels: 3, background: "#111111" } })
  .composite([{ input: await draw("lockup-dark", 880).toBuffer(), gravity: "centre" }])
  .png({ compressionLevel: 9 }).toFile("public/eagle-info-logo.png");

// favicon.ico: PNG pictures behind the small header the format asks for.
const sizes = [16, 32, 48];
const pictures = await Promise.all(sizes.map((s) => draw("small", s).toBuffer()));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, i) => {
  const at = 6 + 16 * i;
  header.writeUInt8(s, at);
  header.writeUInt8(s, at + 1);
  header.writeUInt16LE(1, at + 4);
  header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(pictures[i].length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += pictures[i].length;
});
writeFileSync("public/brand/eagle-favicon.ico", Buffer.concat([header, ...pictures]));
