// Pure TypeScript F3M1 (4-bit Palette RLE) encoder & minimal Indexed PNG generator
// Used both for Phase 0 hardware probing on Huawei Watch Fit 3 and as reference codec
// shared with the Companion Android App.

export type RgbColor = [number, number, number];

// 16-color Dark Mode Navigation Map Palette (exact match to Fit3 Map visual style)
export const DARK_MAP_PALETTE: RgbColor[] = [
  [32, 34, 36],     // 0: Map dark background (#202224)
  [39, 41, 44],     // 1: Building block (#27292C)
  [16, 18, 20],     // 2: Dark alley (#101214)
  [56, 60, 66],     // 3: Street casing (#383C42)
  [86, 91, 98],     // 4: Primary street fill (#565B62)
  [124, 130, 138],  // 5: Center dashed line (#7C828A)
  [168, 159, 122],  // 6: Major arterial pale gold (#A89F7A)
  [24, 44, 64],     // 7: Water / lake (#182C40)
  [29, 46, 35],     // 8: Park green (#1D2E23)
  [128, 140, 156],  // 9: Passed route gray-blue (#808C9C)
  [45, 89, 158],    // 10: Active route outer glow (#2D599E)
  [96, 165, 250],   // 11: Active route bright border (#60A5FA)
  [29, 111, 242],   // 12: Active route vivid blue core (#1D6FF2)
  [245, 194, 66],   // 13: Accent gold (#F5C242)
  [217, 43, 43],    // 14: Alert red (#D92B2B)
  [242, 246, 250]   // 15: Crisp white (#F2F6FA)
];

/**
 * Encodes an indexed 4-bit pixel grid (values 0..15) into compact F3M1 binary format:
 * - Bytes 0..3: "F3M1"
 * - Byte 4: srcW / 2  (e.g. 102 -> 204px)
 * - Byte 5: srcH / 2  (e.g. 120 -> 240px)
 * - Byte 6: scale     (1 or 2; 2 doubles pixels 2x2 -> 408x480 native Fit 3 screen)
 * - Byte 7: paletteCount (<= 16)
 * - Palette entries: paletteCount * 3 bytes in [B, G, R] order (matches LiteOS ARGB8888 LE!)
 * - RLE stream:
 *   - 1 byte if run length 1..8:    (len - 1) << 4 | colorIdx
 *   - 2 bytes if run length 9..2056: 0x80 | (((len - 9) >> 8) << 4) | colorIdx, (len - 9) & 0xFF
 */
export function encodeF3M1(
  indices: Uint8Array,
  srcW: number,
  srcH: number,
  scale: number,
  palette: RgbColor[] = DARK_MAP_PALETTE
): Uint8Array {
  const palCount = Math.min(16, palette.length);
  const out: number[] = [
    0x46, 0x33, 0x4d, 0x31, // "F3M1"
    (srcW >> 1) & 0xff,
    (srcH >> 1) & 0xff,
    scale & 0xff,
    palCount & 0xff
  ];

  for (let i = 0; i < palCount; i++) {
    const [r, g, b] = palette[i];
    out.push(b & 0xff, g & 0xff, r & 0xff);
  }

  const total = srcW * srcH;
  let pos = 0;
  while (pos < total) {
    const color = indices[pos] & 0x0f;
    let run = 1;
    while (pos + run < total && run < 2056 && (indices[pos + run] & 0x0f) === color) {
      run++;
    }
    if (run <= 8) {
      out.push((((run - 1) & 0x07) << 4) | color);
    } else {
      const rem = run - 9;
      const hi = (rem >> 8) & 0x07;
      const lo = rem & 0xff;
      out.push(0x80 | (hi << 4) | color, lo);
    }
    pos += run;
  }

  return new Uint8Array(out);
}

/**
 * Generates a realistic 204x240 dark-mode probe map (scales 2x -> 408x480 on Fit 3).
 * Features a distinctive green-park + vivid blue turn-left/right route + gold arterial
 * so visual confirmation on the watch screen is unmistakable from built-in demo maps.
 */
export function buildProbeMapGrid(srcW = 204, srcH = 240): Uint8Array {
  const grid = new Uint8Array(srcW * srcH); // filled with 0 (dark background)

  const fillRect = (x0: number, y0: number, w: number, h: number, c: number) => {
    const x1 = Math.min(srcW, Math.max(0, x0 + w));
    const y1 = Math.min(srcH, Math.max(0, y0 + h));
    for (let y = Math.max(0, y0); y < y1; y++) {
      const row = y * srcW;
      for (let x = Math.max(0, x0); x < x1; x++) {
        grid[row + x] = c;
      }
    }
  };

  const drawThickLine = (x0: number, y0: number, x1: number, y1: number, halfW: number, c: number) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let s = 0; s <= steps; s++) {
      const cx = Math.round(x0 + ((x1 - x0) * s) / steps);
      const cy = Math.round(y0 + ((y1 - y0) * s) / steps);
      fillRect(cx - halfW, cy - halfW, halfW * 2 + 1, halfW * 2 + 1, c);
    }
  };

  // Water lake on top-left & park block on middle-right (easy visual probe markers!)
  fillRect(6, 28, 66, 94, 7);
  fillRect(130, 102, 62, 66, 8);

  // Subtle city blocks
  fillRect(14, 134, 62, 54, 1);
  fillRect(128, 34, 58, 48, 1);

  // Alleys
  fillRect(46, 146, 3, 36, 2);
  fillRect(46, 178, 28, 3, 2);

  // Primary road grid (vertical at x=102, horizontal at y=86 & y=194)
  fillRect(96, 0, 13, srcH, 3);
  fillRect(98, 0, 9, srcH, 4);
  fillRect(0, 80, srcW, 13, 3);
  fillRect(0, 82, srcW, 9, 4);
  fillRect(0, 188, srcW, 11, 3);
  fillRect(0, 190, srcW, 7, 4);

  // Diagonal major gold arterial across top-right
  drawThickLine(112, 0, 203, 56, 3, 6);

  // Passed route (below rider at y=133)
  fillRect(99, 133, 7, 107, 9);

  // Active blue navigation route: up from rider (102,133) -> turn right at (102,86) -> east
  fillRect(96, 80, 13, 56, 10);
  fillRect(96, 80, 108, 13, 10);
  fillRect(98, 82, 9, 53, 11);
  fillRect(98, 82, 106, 9, 11);
  fillRect(100, 84, 5, 50, 12);
  fillRect(100, 84, 104, 5, 12);

  // Bright gold probe badge near top-right corner ("LIVE" visual check)
  fillRect(166, 36, 24, 10, 13);

  return grid;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      chars[(n >> 18) & 63] +
      chars[(n >> 12) & 63] +
      chars[(n >> 6) & 63] +
      chars[n & 63];
  }
  if (i < bytes.length) {
    const rem = bytes.length - i;
    const n = (bytes[i] << 16) | (rem === 2 ? bytes[i + 1] << 8 : 0);
    out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63];
    out += rem === 2 ? chars[(n >> 6) & 63] + "=" : "==";
  }
  return out;
}

// Minimal CRC32 + Adler32 + Indexed PNG8 (4-bit palette) generator for Phase 0 direct-PNG probe
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  dv.setUint32(8 + data.length, crc, false);
  return out;
}

async function zlibDeflate(raw: Uint8Array): Promise<Uint8Array> {
  // Cloudflare Workers & Node 20+ natively support CompressionStream('deflate') (zlib format!)
  const cs = new CompressionStream("deflate");
  const writer = cs.writable.getWriter();
  writer.write(raw);
  writer.close();
  const res = new Response(cs.readable);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Encodes a 4-bit indexed grid (values 0..15) into a compact real PNG file (< 2.5 KB).
 */
export async function encodeIndexedPng4(
  indices: Uint8Array,
  width: number,
  height: number,
  palette: RgbColor[] = DARK_MAP_PALETTE
): Promise<Uint8Array> {
  const rowBytes = Math.ceil(width / 2);
  const raw = new Uint8Array((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const dstRow = y * (rowBytes + 1);
    raw[dstRow] = 0; // filter None
    const srcRow = y * width;
    for (let x = 0; x < width; x += 2) {
      const hi = indices[srcRow + x] & 0x0f;
      const lo = x + 1 < width ? indices[srcRow + x + 1] & 0x0f : 0;
      raw[dstRow + 1 + (x >> 1)] = (hi << 4) | lo;
    }
  }

  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width, false);
  dv.setUint32(4, height, false);
  ihdr[8] = 4; // bit depth = 4-bit indexed
  ihdr[9] = 3; // color type = indexed palette
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const palCount = Math.min(16, palette.length);
  const plte = new Uint8Array(palCount * 3);
  for (let i = 0; i < palCount; i++) {
    plte[i * 3] = palette[i][0];
    plte[i * 3 + 1] = palette[i][1];
    plte[i * 3 + 2] = palette[i][2];
  }

  const compressed = await zlibDeflate(raw);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIHDR = pngChunk("IHDR", ihdr);
  const cPLTE = pngChunk("PLTE", plte);
  const cIDAT = pngChunk("IDAT", compressed);
  const cIEND = pngChunk("IEND", new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIHDR.length + cPLTE.length + cIDAT.length + cIEND.length);
  let off = 0;
  for (const part of [sig, cIHDR, cPLTE, cIDAT, cIEND]) {
    png.set(part, off);
    off += part.length;
  }
  return png;
}
