/**
 * Rasterizes the FarView icon specs (src/components/icons.ts) to a PNG
 * contact sheet so the outline icons can be reviewed without a device.
 *
 * Run: node scripts/preview-icons.mjs
 */

import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The specs are authored in TypeScript; compile them to plain JS first.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.expo', 'icon-preview.png');

let ICON_SPECS;
let ICON_NAMES;
{
  const { execSync } = await import('node:child_process');
  const jsDir = join(ROOT, '.expo', 'icons-js');
  execSync(
    `npx tsc src/components/icons.ts --ignoreConfig --outDir "${jsDir}" --module esnext --target es2020 --moduleResolution bundler`,
    { cwd: ROOT, stdio: 'inherit' },
  );
  ({ ICON_SPECS, ICON_NAMES } = await import(
    new URL(`file://${join(jsDir, 'icons.js')}`).href
  ));
}

// ---------------------------------------------------------------------------
// PNG encoder
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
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
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Rasterizer
// ---------------------------------------------------------------------------

const CELL = 72; // pixels per icon cell
const COLS = 8;

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

function sdRoundRect(px, py, cx, cy, hw, hh, radius) {
  const qx = Math.abs(px - cx) - (hw - radius);
  const qy = Math.abs(py - cy) - (hh - radius);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return (
    Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - radius
  );
}

function coverageFor(shape, px, py, aa) {
  switch (shape.kind) {
    case 'ring': {
      const band = Math.abs(sdCircle(px, py, shape.x, shape.y, shape.r)) - shape.t / 2;
      return 1 - smoothstep(-aa, aa, band);
    }
    case 'arc': {
      const band =
        Math.abs(sdCircle(px, py, shape.x, shape.y, shape.r)) - shape.t / 2;
      let coverage = 1 - smoothstep(-aa, aa, band);
      const halfStep =
        shape.half === 'top'
          ? 1 - smoothstep(-aa, aa, shape.y - py)
          : 1 - smoothstep(-aa, aa, py - shape.y);
      return coverage * halfStep;
    }
    case 'dot':
      return 1 - smoothstep(-aa, aa, sdCircle(px, py, shape.x, shape.y, shape.r));
    case 'bar':
    case 'box': {
      const cx = shape.x + shape.w / 2;
      const cy = shape.y + shape.h / 2;
      // Inverse transform: rotate/skew around the box centre (degrees).
      let lx = px;
      let ly = py;
      if (shape.skewX) {
        const tan = Math.tan((shape.skewX * Math.PI) / 180);
        // Match CSS/RN skewX: x' = x + y_rel * tan(a)
        lx += (ly - cy) * tan;
      }
      if (shape.rot) {
        const a = (-shape.rot * Math.PI) / 180;
        const dx = lx - cx;
        const dy = ly - cy;
        lx = cx + dx * Math.cos(a) - dy * Math.sin(a);
        ly = cy + dx * Math.sin(a) + dy * Math.cos(a);
      }
      const rr = shape.rr ?? shape.h / 2;
      if (shape.kind === 'bar') {
        return 1 - smoothstep(-aa, aa, sdRoundRect(lx, ly, cx, cy, shape.w / 2, shape.h / 2, rr));
      }
      const outer = sdRoundRect(lx, ly, cx, cy, shape.w / 2, shape.h / 2, shape.rr ?? 2);
      const band = Math.abs(outer) - shape.t / 2;
      return 1 - smoothstep(-aa, aa, band);
    }
    default:
      return 0;
  }
}

const names = [...ICON_NAMES];
const rows = Math.ceil(names.length / COLS);
const width = COLS * CELL;
const height = rows * CELL;
const canvas = Buffer.alloc(width * height * 4);

// White background
for (let i = 0; i < width * height; i += 1) {
  canvas[i * 4] = 0xf5;
  canvas[i * 4 + 1] = 0xf7;
  canvas[i * 4 + 2] = 0xfa;
  canvas[i * 4 + 3] = 255;
}

// Mark drawn in primary colour
const PRIMARY = [0x00, 0xd2, 0xc4];

names.forEach((name, index) => {
  const col = index % COLS;
  const row = Math.floor(index / COLS);
  const scale = CELL / 24;
  const aa = 1 / scale;
  const shapes = ICON_SPECS[name];
  for (let y = 0; y < CELL; y += 1) {
    for (let x = 0; x < CELL; x += 1) {
      const dx = col * CELL + x;
      const dy = row * CELL + y;
      const di = (dy * width + dx) * 4;
      let cov = 0;
      for (const shape of shapes) {
        const c =
          coverageFor(
            shape,
            (x + 0.5) / scale,
            (y + 0.5) / scale,
            aa,
          ) * (shape.o ?? 1);
        cov = cov + c * (1 - cov);
      }
      if (cov <= 0.002) continue;
      for (let c = 0; c < 3; c += 1) {
        canvas[di + c] = Math.round(PRIMARY[c] * cov + canvas[di + c] * (1 - cov));
      }
    }
  }
});

writeFileSync(OUT, encodePng(width, height, canvas));
console.log(`✓ ${OUT} (${names.length} icons, ${width}×${height})`);
