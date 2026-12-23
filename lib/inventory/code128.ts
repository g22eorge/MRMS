/**
 * Code 128 (set B), the barcode printed on item labels (ADR-015). It holds any
 * printable ASCII, so an item's own code prints as well as a maker's number,
 * and every shop scanner reads it.
 */
const WIDTHS = (
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 " +
  "223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 " +
  "112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 " +
  "311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 " +
  "122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 " +
  "214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112"
).split(" ");

const START_B = 104;
const STOP = 106;

export type Bar = { x: number; width: number };

/** The black bars in modules, and how many modules wide the code is. Null when it cannot be printed. */
export function code128(text: string): { bars: Bar[]; modules: number } | null {
  if (!text || !/^[\x20-\x7e]+$/.test(text)) return null;
  const values = [...text].map((char) => char.charCodeAt(0) - 32);
  const check = values.reduce((sum, value, i) => sum + value * (i + 1), START_B) % 103;
  const bars: Bar[] = [];
  let x = 0;
  for (const value of [START_B, ...values, check, STOP]) {
    [...WIDTHS[value]].forEach((digit, i) => {
      const width = Number(digit);
      if (i % 2 === 0) bars.push({ x, width });
      x += width;
    });
  }
  return { bars, modules: x };
}
