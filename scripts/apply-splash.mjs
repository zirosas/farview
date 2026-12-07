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
  readFileSync(join(ROOT, 'assets', 'splash-mark.png')),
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
  '<color name="colorPrimary">#142D2B</color>',
);
if (!colorsXml.includes('farview_splash_bg')) {
  colorsXml = colorsXml.replace(
    '</resources>',
    '  <color name="farview_splash_bg">#142D2B</color>\n</resources>\n',
  );
}
colorsXml = colorsXml.replace(/<color name="farview_splash_bg">[^<]*<\/color>/, '<color name="farview_splash_bg">#142D2B</color>');
writeFileSync(colorsPath, colorsXml);

console.log('✓ FarView splash applied to android/app/src/main/res');
