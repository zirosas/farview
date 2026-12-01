/**
 * FarView brand asset generator.
 *
 * Generates the app icon, adaptive icon foreground, splash and in-app eye
 * mark as PNGs using only Node built-ins (zlib for DEFLATE). The mark is the
 * FarView "eye" glyph: a teal almond-shaped outline with a dark iris.
 *
 * Run: node scripts/generate-assets.mjs
 */

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'assets');

// Brand colours (docs/farview.png)
const PRIMARY = [0x00, 0xd2, 0xc4]; // #00D2C4
const NEUTRAL = [0x12, 0x15, 0x1c]; // #12151C
const WHITE = [0xff, 0xff, 0xff];

// ---------------------------------------------------------------------------
// PNG encoder (RGBA, 8-bit, no interlace)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  // stride + filter byte per row
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Drawing helpers (per-pixel, anti-aliased via signed distance)
// ---------------------------------------------------------------------------

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Signed distance to a rounded rectangle. Negative inside. */
function sdRoundRect(px, py, cx, cy, hw, hh, radius) {
  const qx = Math.abs(px - cx) - (hw - radius);
  const qy = Math.abs(py - cy) - (hh - radius);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - radius;
}

/** Signed distance to a filled circle. */
function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

/**
 * FarView eye mark.
 *
 * The almond outline is the boundary of the intersection of two circles
 * (top/bottom lids). Returns the anti-aliased coverage [0..1] of the mark at
 * a normalised coordinate in [-1, 1].
 */
function eyeCoverage(nx, ny, aa = 0.008, opts = {}) {
  const outline = opts.outline ?? 0.085; // stroke thickness
  const lidR = 1.0; // lid circle radius
  const lidOffset = 0.55; // vertical offset of lid centres
  const irisR = 0.3; // iris radius

  const topLid = sdCircle(nx, ny, 0, lidOffset, lidR);
  const bottomLid = sdCircle(nx, ny, 0, -lidOffset, lidR);
  const inside = Math.max(topLid, bottomLid); // lens interior (< 0 inside)

  // Outline band around the lens boundary.
  const band = Math.abs(inside + outline / 2) - outline / 2;
  let coverage = 1 - smoothstep(-aa, aa, band);

  // Iris.
  const iris = sdCircle(nx, ny, 0, 0, irisR);
  coverage = Math.max(coverage, 1 - smoothstep(-aa, aa, iris));

  // Small glint in the upper-left of the iris.
  const glint = sdCircle(nx + irisR * 0.36, ny - irisR * 0.36, 0, 0, irisR * 0.3);
  coverage -= (1 - smoothstep(-aa * 1.5, aa * 1.5, glint)) * 0.85;

  return Math.min(1, Math.max(0, coverage));
}

/**
 * Render the eye mark onto an RGBA buffer.
 *
 * fg / bg are [r,g,b] arrays; bg alpha defaults to opaque. `scale` maps the
 * mark's [-1,1] space into pixels, centred at (centerX, centerY).
 */
function drawEye(buf, width, height, centerX, centerY, scale, fg, bg, bgAlpha = 255) {
  const aa = 1.5 / scale; // ~1.5px anti-aliasing in normalised units
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const nx = (x - centerX) / scale;
      const ny = (y - centerY) / scale;
      const coverage = eyeCoverage(nx, ny, aa);
      if (coverage <= 0.002 && bgAlpha === 0) continue;
      const fgMix = coverage;
      const bgMix = 1 - coverage;
      buf[i] = Math.round(fg[0] * fgMix + bg[0] * bgMix);
      buf[i + 1] = Math.round(fg[1] * fgMix + bg[1] * bgMix);
      buf[i + 2] = Math.round(fg[2] * fgMix + bg[2] * bgMix);
      buf[i + 3] = Math.round(255 * fgMix + bgAlpha * bgMix);
    }
  }
}

function fill(buf, width, height, color, alpha = 255) {
  for (let i = 0; i < width * height; i += 1) {
    buf[i * 4] = color[0];
    buf[i * 4 + 1] = color[1];
    buf[i * 4 + 2] = color[2];
    buf[i * 4 + 3] = alpha;
  }
}

function makeCanvas(width, height) {
  return { buf: Buffer.alloc(width * height * 4), width, height };
}

// ---------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------

mkdirSync(OUT, { recursive: true });

function write(name, canvas) {
  writeFileSync(join(OUT, name), encodePng(canvas.width, canvas.height, canvas.buf));
  console.log(`✓ assets/${name} (${canvas.width}×${canvas.height})`);
}

// App icon: full-bleed teal with the neutral eye mark. 1024×1024.
{
  const size = 1024;
  const canvas = makeCanvas(size, size);
  fill(canvas.buf, size, size, PRIMARY);
  drawEye(canvas.buf, size, size, size / 2, size / 2, size * 0.33, NEUTRAL, PRIMARY);
  write('icon.png', canvas);
}

// Android adaptive-icon foreground: neutral eye on transparent, drawn inside
// the 66% safe zone.
{
  const size = 1024;
  const canvas = makeCanvas(size, size);
  fill(canvas.buf, size, size, NEUTRAL, 0);
  drawEye(canvas.buf, size, size, size / 2, size / 2, size * 0.21, NEUTRAL, [0, 0, 0], 0);
  write('adaptive-icon.png', canvas);
}

// Splash: neutral background with the teal mark. 1284×2778 (iPhone 6.5").
{
  const width = 1284;
  const height = 2778;
  const canvas = makeCanvas(width, height);
  fill(canvas.buf, width, height, NEUTRAL);
  drawEye(canvas.buf, width, height, width / 2, height / 2 - 40, width * 0.14, PRIMARY, NEUTRAL);
  write('splash.png', canvas);
}

// In-app logo mark: primary eye on transparent. 512×512.
{
  const size = 512;
  const canvas = makeCanvas(size, size);
  fill(canvas.buf, size, size, PRIMARY, 0);
  drawEye(canvas.buf, size, size, size / 2, size / 2, size * 0.4, PRIMARY, [0, 0, 0], 0);
  write('eye.png', canvas);
}

// Light-mode variant of the in-app mark: neutral eye on transparent.
{
  const size = 512;
  const canvas = makeCanvas(size, size);
  fill(canvas.buf, size, size, PRIMARY, 0);
  drawEye(canvas.buf, size, size, size / 2, size / 2, size * 0.4, NEUTRAL, [0, 0, 0], 0);
  write('eye-dark.png', canvas);
}

// Favicon. 64×64.
{
  const size = 64;
  const canvas = makeCanvas(size, size);
  fill(canvas.buf, size, size, PRIMARY);
  drawEye(canvas.buf, size, size, size / 2, size / 2, size * 0.33, NEUTRAL, PRIMARY);
  write('favicon.png', canvas);
}

console.log('Done.');
