#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const problems = [];
const warnings = [];

function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  const values = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

const env = {
  ...readEnvFile(path.join(root, '.env')),
  ...readEnvFile(path.join(root, '.env.local')),
  ...process.env,
};

if (env.EXPO_PUBLIC_APP_ENV === 'development') {
  problems.push(
    'EXPO_PUBLIC_APP_ENV=development is set; release builds must be production. Remove it from .env/.env.local.',
  );
}
if (
  env.EXPO_PUBLIC_ALLOW_STATIC_TURN !== 'true' &&
  (env.EXPO_PUBLIC_TURN_URL ||
    env.EXPO_PUBLIC_TURN_USERNAME ||
    env.EXPO_PUBLIC_TURN_CREDENTIAL)
) {
  problems.push(
    'EXPO_PUBLIC_TURN_* credentials are set; production builds must use Worker-issued short-lived credentials.',
  );
}
if (/^http:\/\//i.test(env.EXPO_PUBLIC_SIGNALING_URL ?? '')) {
  problems.push(
    'EXPO_PUBLIC_SIGNALING_URL uses cleartext http://; use https:// for release builds.',
  );
}
if (!env.EXPO_PUBLIC_SIGNALING_URL) {
  warnings.push('EXPO_PUBLIC_SIGNALING_URL is not set; the release app cannot connect.');
}
if (!env.EXPO_PUBLIC_SUPABASE_URL || !env.EXPO_PUBLIC_SUPABASE_ANON_KEY) {
  warnings.push('Supabase URL/anon key are not set; sign-in will be unavailable.');
}
if (!env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID) {
  warnings.push(
    'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is not set; native Google sign-in will be unavailable.',
  );
}

if (!app.android?.package || app.android.package === 'com.farview.poc') {
  problems.push('app.json android.package is still the POC id.');
}
if (app.android?.package !== app.ios?.bundleIdentifier) {
  warnings.push('Android package and iOS bundle identifier differ.');
}
if (app.version !== pkg.version) {
  problems.push(
    `app.json version ${app.version} does not match package.json version ${pkg.version}.`,
  );
}
if (!app.android?.versionCode || app.android.versionCode < 1) {
  problems.push('android.versionCode must be a positive integer.');
}
if (
  (app.plugins ?? []).some(
    (plugin) =>
      (Array.isArray(plugin) ? plugin[0] : plugin) ===
      './plugins/with-release-config',
  ) === false
) {
  problems.push('plugins/with-release-config is not registered in app.json.');
}

const gradle = path.join(root, 'android', 'app', 'build.gradle');
if (fs.existsSync(gradle)) {
  const source = fs.readFileSync(gradle, 'utf8');
  if (!source.includes('FARVIEW_RELEASE_CONFIG')) {
    warnings.push(
      'android/app/build.gradle has no release config; run `npm run prebuild`.',
    );
  }
  if (/buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?signingConfig signingConfigs\.debug/.test(source)) {
    problems.push('Release build still signs with the debug key.');
  }
} else {
  warnings.push('android/ has not been generated; release signing not checked.');
}

const keystoreProperties = [
  path.join(root, 'keystore.properties'),
  path.join(root, 'android', 'keystore.properties'),
];
if (
  !keystoreProperties.some((file) => fs.existsSync(file)) &&
  !process.env.FARVIEW_UPLOAD_STORE_FILE
) {
  warnings.push(
    'No upload key configured (keystore.properties or FARVIEW_UPLOAD_*).',
  );
}

console.log(`FarView ${app.version} · ${app.android?.package} · versionCode ${app.android?.versionCode}`);
for (const warning of warnings) console.warn(`warning: ${warning}`);
for (const problem of problems) console.error(`error: ${problem}`);

if (problems.length > 0) process.exit(1);
console.log('release:check: ok');
