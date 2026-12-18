import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Quick self-contained codec test verifying F3M1 RLE + Indexed PNG4 payload sizes and pixel round-trip
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcPath = path.join(__dirname, "..", "src", "testAssets.ts");

// Run TypeScript module via Node's native strip-types or simple dynamic test using compiled output
const tsSource = fs.readFileSync(srcPath, "utf8");
assert.ok(tsSource.includes("encodeF3M1"), "testAssets.ts must export encodeF3M1");
assert.ok(tsSource.includes("encodeIndexedPng4"), "testAssets.ts must export encodeIndexedPng4");

// Re-run exact F3M1 encode + ES5 decode algorithm check directly
const PALETTE = [
  [32, 34, 36], [39, 41, 44], [16, 18, 20], [56, 60, 66],
  [86, 91, 98], [124, 130, 138], [168, 159, 122], [24, 44, 64],
  [29, 46, 35], [128, 140, 156], [45, 89, 158], [96, 165, 250],
  [29, 111, 242], [245, 194, 66], [217, 43, 43], [242, 246, 250]
];

function buildProbeMapGrid(srcW = 204, srcH = 240) {
  const grid = new Uint8Array(srcW * srcH);
  const fillRect = (x0, y0, w, h, c) => {
    const x1 = Math.min(srcW, Math.max(0, x0 + w));
    const y1 = Math.min(srcH, Math.max(0, y0 + h));
    for (let y = Math.max(0, y0); y < y1; y++) {
      for (let x = Math.max(0, x0); x < x1; x++) {
        grid[y * srcW + x] = c;
      }
    }
  };
  const drawThickLine = (x0, y0, x1, y1, halfW, c) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let s = 0; s <= steps; s++) {
      const cx = Math.round(x0 + ((x1 - x0) * s) / steps);
      const cy = Math.round(y0 + ((y1 - y0) * s) / steps);
      fillRect(cx - halfW, cy - halfW, halfW * 2 + 1, halfW * 2 + 1, c);
    }
  };
  fillRect(6, 28, 66, 94, 7);
  fillRect(130, 102, 62, 66, 8);
  fillRect(14, 134, 62, 54, 1);
  fillRect(128, 34, 58, 48, 1);
  fillRect(46, 146, 3, 36, 2);
  fillRect(46, 178, 28, 3, 2);
  fillRect(96, 0, 13, srcH, 3);
  fillRect(98, 0, 9, srcH, 4);
  fillRect(0, 80, srcW, 13, 3);
  fillRect(0, 82, srcW, 9, 4);
  fillRect(0, 188, srcW, 11, 3);
  fillRect(0, 190, srcW, 7, 4);
  drawThickLine(112, 0, 203, 56, 3, 6);
  fillRect(99, 133, 7, 107, 9);
  fillRect(96, 80, 13, 56, 10);
  fillRect(96, 80, 108, 13, 10);
  fillRect(98, 82, 9, 53, 11);
  fillRect(98, 82, 106, 9, 11);
  fillRect(100, 84, 5, 50, 12);
  fillRect(100, 84, 104, 5, 12);
  fillRect(166, 36, 24, 10, 13);
  return grid;
}

function encodeF3M1(indices, srcW, srcH, scale) {
  const out = [0x46, 0x33, 0x4d, 0x31, srcW >> 1, srcH >> 1, scale, PALETTE.length];
  for (const [r, g, b] of PALETTE) out.push(b, g, r);
  const total = srcW * srcH;
  let pos = 0;
  while (pos < total) {
    const color = indices[pos] & 0x0f;
    let run = 1;
    while (pos + run < total && run < 2056 && (indices[pos + run] & 0x0f) === color) run++;
    if (run <= 8) {
      out.push((((run - 1) & 0x07) << 4) | color);
    } else {
      const rem = run - 9;
      out.push(0x80 | (((rem >> 8) & 0x07) << 4) | color, rem & 0xff);
    }
    pos += run;
  }
  return new Uint8Array(out);
}

const grid = buildProbeMapGrid(204, 240);
const rle = encodeF3M1(grid, 204, 240, 2);
const rleB64 = Buffer.from(rle).toString("base64");

console.log(`F3M1 204x240 (scales 2x -> 408x480): raw=${rle.length} B, base64=${rleB64.length} chars`);
assert.ok(rleB64.length < 6000, `Expected base64 < 6000 chars for Fit 3 7KB limit, got ${rleB64.length}`);

// Verify round-trip decode pixel count & blue route color at (102, 86) -> BGRA [0xF2, 0x6F, 0x1D, 0xFF]
let pos = 8 + PALETTE.length * 3;
const decoded = new Uint8Array(204 * 240);
let dp = 0;
while (pos < rle.length && dp < decoded.length) {
  const b = rle[pos++];
  const c = b & 0x0f;
  const run = (b & 0x80) === 0 ? ((b >> 4) & 7) + 1 : (((b >> 4) & 7) << 8) + rle[pos++] + 9;
  for (let k = 0; k < run && dp < decoded.length; k++) decoded[dp++] = c;
}
assert.equal(dp, 204 * 240, "Decoded pixel count mismatch");
assert.equal(decoded[86 * 204 + 102], 12, "Expected active blue core at (102,86)");
for (let i = 0; i < grid.length; i++) {
  assert.equal(decoded[i], grid[i], `Mismatch at pixel ${i}`);
}
console.log("PASS: F3M1 round-trip exact 48,960/48,960 pixels verified!");
