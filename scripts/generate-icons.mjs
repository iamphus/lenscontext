import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SIZES = [16, 32, 48, 128];
const outDir = resolve(import.meta.dirname, '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });

// CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Signed distance for a rounded box centered at (0,0) with half-extents (bx, by) and radius r
function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

/**
 * Minimalist Linear/Raycast-style monochrome icon:
 * - Ink-black (#111113) rounded square with crisp 1px subtle highlight edge
 * - Four clean viewfinder corner brackets + centered minimalist lens circle in #F4F4F6
 */
function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.2 / size;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      // Normalized coords in [-0.5, 0.5]
      const x = (px + 0.5) / size - 0.5;
      const y = (py + 0.5) / size - 0.5;

      // Outer squircle background
      const bgDist = sdRoundedBox(x, y, 0.46, 0.46, 0.14);
      const bgAlpha = 1 - smoothstep(-aa, aa, bgDist);

      if (bgAlpha <= 0) continue;

      // Base ink-black surface (#111113)
      let r = 17;
      let g = 17;
      let b = 19;

      // Subtle inner hairline border (#2B2B30)
      const borderBand = Math.abs(bgDist + 0.018) - 0.012;
      const borderMix = (1 - smoothstep(-aa, aa, borderBand)) * 0.45;
      r = r * (1 - borderMix) + 52 * borderMix;
      g = g * (1 - borderMix) + 52 * borderMix;
      b = b * (1 - borderMix) + 58 * borderMix;

      // Foreground viewfinder frame (corner brackets) + center lens ring
      const frameOuter = sdRoundedBox(x, y, 0.27, 0.27, 0.055);
      const stroke = size <= 16 ? 0.044 : 0.036;
      const frameStrokeDist = Math.abs(frameOuter) - stroke * 0.5;

      // Cut gaps in the middle of each side to form crisp viewfinder corner brackets
      const gapHalf = 0.095;
      const inHorizGap = Math.abs(x) < gapHalf && Math.abs(y) > 0.15;
      const inVertGap = Math.abs(y) < gapHalf && Math.abs(x) > 0.15;
      const bracketMask = inHorizGap || inVertGap ? 0 : 1 - smoothstep(-aa, aa, frameStrokeDist);

      // Center precision lens ring
      const ringRadius = 0.105;
      const ringDist = Math.abs(Math.hypot(x, y) - ringRadius) - stroke * 0.48;
      const ringMask = 1 - smoothstep(-aa, aa, ringDist);

      const fgMix = Math.max(bracketMask, ringMask);
      if (fgMix > 0) {
        r = r * (1 - fgMix) + 244 * fgMix;
        g = g * (1 - fgMix) + 244 * fgMix;
        b = b * (1 - fgMix) + 246 * fgMix;
      }

      const idx = (py * size + px) * 4;
      rgba[idx] = Math.round(r);
      rgba[idx + 1] = Math.round(g);
      rgba[idx + 2] = Math.round(b);
      rgba[idx + 3] = Math.round(bgAlpha * 255);
    }
  }

  return encodePng(size, size, rgba);
}

for (const size of SIZES) {
  const png = renderIcon(size);
  writeFileSync(resolve(outDir, `icon${size}.png`), png);
  console.log(`Generated icon${size}.png (${png.length} bytes)`);
}
