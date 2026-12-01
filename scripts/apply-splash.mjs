/**
 * Applies the FarView brand splash screen to the generated Android project.
 *
 * `expo prebuild` only wires a branded Android splash when the
 * `expo-splash-screen` package is installed; since the project deliberately
 * keeps its dependency list minimal, this script patches the generated
 * resources instead. Run after every `expo prebuild`:
 *
 *   npx expo prebuild --platform android && node scripts/apply-splash.mjs
 */

import { deflateSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RES = join(ROOT, 'android', 'app', 'src', 'main', 'res');

if (!existsSync(RES)) {
  console.error('android/ not found — run `expo prebuild --platform android` first.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Minimal PNG encoder (RGBA)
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
// Eye mark (same geometry as scripts/generate-assets.mjs)
// ---------------------------------------------------------------------------

const PRIMARY = [0x00, 0xd2, 0xc4];

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

function eyeCoverage(nx, ny, aa) {
  const outline = 0.085;
  const lidR = 1.0;
  const lidOffset = 0.55;
  const irisR = 0.3;

  const topLid = sdCircle(nx, ny, 0, lidOffset, lidR);
  const bottomLid = sdCircle(nx, ny, 0, -lidOffset, lidR);
  const inside = Math.max(topLid, bottomLid);

  const band = Math.abs(inside + outline / 2) - outline / 2;
  let coverage = 1 - smoothstep(-aa, aa, band);

  const iris = sdCircle(nx, ny, 0, 0, irisR);
  coverage = Math.max(coverage, 1 - smoothstep(-aa, aa, iris));

  const glint = sdCircle(nx + irisR * 0.36, ny - irisR * 0.36, 0, 0, irisR * 0.3);
  coverage -= (1 - smoothstep(-aa * 1.5, aa * 1.5, glint)) * 0.85;

  return Math.min(1, Math.max(0, coverage));
}

/** Transparent-background eye mark, `size` px wide. */
function makeEyePng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = (size * 0.42) / 2;
  const aa = 1.5 / scale;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const coverage = eyeCoverage(
        (x - size / 2) / scale,
        (y - size / 2) / scale,
        aa,
      );
      rgba[i] = PRIMARY[0];
      rgba[i + 1] = PRIMARY[1];
      rgba[i + 2] = PRIMARY[2];
      rgba[i + 3] = Math.round(coverage * 255);
    }
  }
  return encodePng(size, size, rgba);
}

// ---------------------------------------------------------------------------
// Patch the generated resources
// ---------------------------------------------------------------------------

// 1. Remove the stock splash bitmaps from every density bucket.
for (const bucket of [
  'drawable-mdpi',
  'drawable-hdpi',
  'drawable-xhdpi',
  'drawable-xxhdpi',
  'drawable-xxxhdpi',
  'drawable',
]) {
  const target = join(RES, bucket, 'splashscreen_logo.png');
  if (existsSync(target)) rmSync(target);
}

// 2. A single density-independent splash image (nodpi, centred by XML).
mkdirSync(join(RES, 'drawable-nodpi'), { recursive: true });
writeFileSync(
  join(RES, 'drawable-nodpi', 'farview_splash_logo.png'),
  makeEyePng(420),
);

// 3. Splash drawable: brand background + centred logo.
writeFileSync(
  join(RES, 'drawable', 'splashscreen_logo.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item android:drawable="@color/farview_splash_bg" />
  <item>
    <bitmap
      android:src="@drawable/farview_splash_logo"
      android:gravity="center" />
  </item>
</layer-list>
`,
);

// 4. colours.xml — brand splash background + primary colour.
const colorsPath = join(RES, 'values', 'colors.xml');
let colorsXml = readFileSync(colorsPath, 'utf8');
colorsXml = colorsXml.replace(
  /<color name="colorPrimary">[^<]*<\/color>/,
  '<color name="colorPrimary">#12151C</color>',
);
if (!colorsXml.includes('farview_splash_bg')) {
  colorsXml = colorsXml.replace(
    '</resources>',
    '  <color name="farview_splash_bg">#12151C</color>\n</resources>\n',
  );
}
writeFileSync(colorsPath, colorsXml);

console.log('✓ FarView splash applied to android/app/src/main/res');
