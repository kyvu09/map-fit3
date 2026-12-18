import file from '@system.file';

// Pure ES5 Base64 + F3M1 (4-bit Palette RLE) streaming decoder for Huawei Watch Fit 3
// Outputs native LiteOS UIImage .png.bin files ([00 01 00 00, wL, wH, hL, hH] + BGRA pixels)
// Uses a single small reusable band buffer (~19 KB) and yields via setTimeout to keep
// JerryScript heap, stack, and LiteOS UI thread completely safe. Zero RegExp.

var B64_LOOKUP = null;

function initB64Lookup() {
  if (B64_LOOKUP !== null) {
    return;
  }
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var tbl = [];
  var i;
  for (i = 0; i < 128; i++) {
    tbl.push(-1);
  }
  for (i = 0; i < chars.length; i++) {
    tbl[chars.charCodeAt(i)] = i;
  }
  B64_LOOKUP = tbl;
}

export function decodeBase64ToUint8(b64) {
  initB64Lookup();
  if (!b64 || typeof b64 !== 'string') {
    return new Uint8Array(0);
  }
  var len = b64.length;
  var pad = 0;
  if (len >= 2 && b64.charAt(len - 1) === '=') {
    pad = pad + 1;
    if (b64.charAt(len - 2) === '=') {
      pad = pad + 1;
    }
  }
  // Ignore any stray whitespace/newlines safely without RegExp
  var cleanCodes = [];
  var i;
  for (i = 0; i < len; i++) {
    var code = b64.charCodeAt(i);
    if (code === 61) {
      break; // '='
    }
    if (code < 128 && B64_LOOKUP[code] >= 0) {
      cleanCodes.push(B64_LOOKUP[code]);
    }
  }
  var n = cleanCodes.length;
  var outLen = Math.floor((n * 3) / 4);
  var out = new Uint8Array(outLen);
  var o = 0;
  var j = 0;
  while (j + 3 < n) {
    var v = (cleanCodes[j] << 18) | (cleanCodes[j + 1] << 12) | (cleanCodes[j + 2] << 6) | cleanCodes[j + 3];
    out[o] = (v >> 16) & 255;
    out[o + 1] = (v >> 8) & 255;
    out[o + 2] = v & 255;
    o = o + 3;
    j = j + 4;
  }
  var rem = n - j;
  if (rem === 2 && o < outLen) {
    var v2 = (cleanCodes[j] << 18) | (cleanCodes[j + 1] << 12);
    out[o] = (v2 >> 16) & 255;
  } else if (rem === 3 && o + 1 < outLen) {
    var v3 = (cleanCodes[j] << 18) | (cleanCodes[j + 1] << 12) | (cleanCodes[j + 2] << 6);
    out[o] = (v3 >> 16) & 255;
    out[o + 1] = (v3 >> 8) & 255;
  }
  return out;
}

export function writeRawBase64File(b64Text, targetUri, onSuccess, onFail) {
  try {
    var bytes = decodeBase64ToUint8(b64Text);
    if (!bytes || bytes.length < 16) {
      if (onFail) {
        onFail('EMPTY_B64', bytes ? bytes.length : 0);
      }
      return;
    }
    file.writeArrayBuffer({
      uri: targetUri,
      buffer: bytes,
      append: false,
      success: function () {
        if (onSuccess) {
          onSuccess(targetUri, bytes.length);
        }
      },
      fail: function (data, code) {
        if (onFail) {
          onFail('WRITE_RAW_' + code, bytes.length);
        }
      }
    });
  } catch (e) {
    if (onFail) {
      onFail('RAW_EX_' + String(e), 0);
    }
  }
}

/**
 * Decodes an F3M1 Base64 payload and streams it directly to a LiteOS native .png.bin file.
 * Keeps peak JS heap under ~22 KB regardless of 408x480 output size!
 */
export function decodeF3M1Base64ToBinFile(b64Text, targetUri, onSuccess, onFail) {
  var bytes;
  try {
    bytes = decodeBase64ToUint8(b64Text);
  } catch (e) {
    if (onFail) {
      onFail('B64_EX_' + String(e), 0);
    }
    return;
  }

  if (!bytes || bytes.length < 12) {
    if (onFail) {
      onFail('RLE_TOO_SHORT', bytes ? bytes.length : 0);
    }
    return;
  }
  if (bytes[0] !== 70 || bytes[1] !== 51 || bytes[2] !== 77 || bytes[3] !== 49) {
    if (onFail) {
      onFail('BAD_MAGIC', bytes.length);
    }
    return;
  }

  var srcW = bytes[4] * 2;
  var srcH = bytes[5] * 2;
  var scale = bytes[6];
  var palCount = bytes[7];
  if (srcW <= 0 || srcH <= 0 || (scale !== 1 && scale !== 2) || palCount <= 0 || palCount > 16) {
    if (onFail) {
      onFail('BAD_HEADER', bytes.length);
    }
    return;
  }

  var palEnd = 8 + palCount * 3;
  if (bytes.length <= palEnd) {
    if (onFail) {
      onFail('BAD_PALETTE', bytes.length);
    }
    return;
  }

  var palB = [];
  var palG = [];
  var palR = [];
  var p;
  for (p = 0; p < 16; p++) {
    if (p < palCount) {
      var po = 8 + p * 3;
      palB.push(bytes[po]);
      palG.push(bytes[po + 1]);
      palR.push(bytes[po + 2]);
    } else {
      palB.push(32);
      palG.push(34);
      palR.push(36);
    }
  }

  var outW = srcW * scale;
  var outH = srcH * scale;
  var rowBytes = outW * 4;
  var bandSrcRows = scale === 2 ? 4 : 8; // 8 output rows * 408 * 4 = 13,056 bytes (~13 KB)

  // Step 1: Write 8-byte LiteOS ARGB8888 native .png.bin header
  var hdr = new Uint8Array(8);
  hdr[0] = 0;
  hdr[1] = 1; // mode = 256 (0x00000100 LE)
  hdr[2] = 0;
  hdr[3] = 0;
  hdr[4] = outW & 255;
  hdr[5] = (outW >> 8) & 255;
  hdr[6] = outH & 255;
  hdr[7] = (outH >> 8) & 255;

  // Streaming RLE cursor state
  var rlePos = palEnd;
  var rleLen = bytes.length;
  var runColor = 0;
  var runLeft = 0;
  var curSrcRow = 0;
  var totalWritten = 8;
  var fullBandBuf = new Uint8Array(bandSrcRows * scale * rowBytes);

  function nextColor() {
    while (runLeft <= 0) {
      if (rlePos >= rleLen) {
        return 0;
      }
      var b = bytes[rlePos];
      rlePos = rlePos + 1;
      runColor = b & 15;
      if ((b & 128) === 0) {
        runLeft = ((b >> 4) & 7) + 1;
      } else {
        if (rlePos >= rleLen) {
          runLeft = 1;
        } else {
          var b2 = bytes[rlePos];
          rlePos = rlePos + 1;
          runLeft = (((b >> 4) & 7) << 8) + b2 + 9;
        }
      }
    }
    runLeft = runLeft - 1;
    return runColor;
  }

  function writeNextBand() {
    if (curSrcRow >= srcH) {
      if (onSuccess) {
        onSuccess(targetUri, outW, outH, totalWritten);
      }
      return;
    }

    var rowsThisBand = bandSrcRows;
    if (curSrcRow + rowsThisBand > srcH) {
      rowsThisBand = srcH - curSrcRow;
    }

    var outRowsCount = rowsThisBand * scale;
    var needBytes = outRowsCount * rowBytes;
    var buf = needBytes === fullBandBuf.length ? fullBandBuf : new Uint8Array(needBytes);

    var r;
    var x;
    for (r = 0; r < rowsThisBand; r++) {
      var dstOff1 = r * scale * rowBytes;
      var dstOff2 = scale === 2 ? (dstOff1 + rowBytes) : 0;
      for (x = 0; x < srcW; x++) {
        var ci = nextColor();
        var cb = palB[ci];
        var cg = palG[ci];
        var cr = palR[ci];
        if (scale === 1) {
          var o1 = dstOff1 + x * 4;
          buf[o1] = cb;
          buf[o1 + 1] = cg;
          buf[o1 + 2] = cr;
          buf[o1 + 3] = 255;
        } else {
          var o2 = dstOff1 + x * 8;
          buf[o2] = cb;
          buf[o2 + 1] = cg;
          buf[o2 + 2] = cr;
          buf[o2 + 3] = 255;
          buf[o2 + 4] = cb;
          buf[o2 + 5] = cg;
          buf[o2 + 6] = cr;
          buf[o2 + 7] = 255;

          var o3 = dstOff2 + x * 8;
          buf[o3] = cb;
          buf[o3 + 1] = cg;
          buf[o3 + 2] = cr;
          buf[o3 + 3] = 255;
          buf[o3 + 4] = cb;
          buf[o3 + 5] = cg;
          buf[o3 + 6] = cr;
          buf[o3 + 7] = 255;
        }
      }
    }

    curSrcRow = curSrcRow + rowsThisBand;
    totalWritten = totalWritten + buf.length;

    try {
      file.writeArrayBuffer({
        uri: targetUri,
        buffer: buf,
        append: true,
        success: function () {
          // Yield to LiteOS event loop every band to prevent watchdog / call stack overflow
          setTimeout(writeNextBand, 5);
        },
        fail: function (data, code) {
          if (onFail) {
            onFail('BAND_FAIL_' + code + '_R' + curSrcRow, totalWritten);
          }
        }
      });
    } catch (e) {
      if (onFail) {
        onFail('BAND_EX_' + String(e), totalWritten);
      }
    }
  }

  try {
    file.writeArrayBuffer({
      uri: targetUri,
      buffer: hdr,
      append: false,
      success: function () {
        setTimeout(writeNextBand, 5);
      },
      fail: function (data, code) {
        if (onFail) {
          onFail('HDR_FAIL_' + code, 0);
        }
      }
    });
  } catch (e) {
    if (onFail) {
      onFail('HDR_EX_' + String(e), 0);
    }
  }
}
