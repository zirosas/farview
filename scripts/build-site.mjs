#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const publicSite = JSON.parse(fs.readFileSync(path.join(root, 'site/site.json'), 'utf8'));
const runtimeConfigPath = path.join(root, 'site/runtime-config.json');
// runtime-config.json holds local/public runtime values and is intentionally
// NOT committed (see .gitignore). Values are provided via FARVIEW_* / EXPO_PUBLIC_*
// environment variables instead. Read it only if it exists locally.
const runtime = fs.existsSync(runtimeConfigPath)
  ? JSON.parse(fs.readFileSync(runtimeConfigPath, 'utf8'))
  : {};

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

function pick(...names) {
  for (const name of names) {
    const value = env[name];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

const config = {
  supabaseUrl: pick('FARVIEW_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_URL') || runtime.supabaseUrl,
  supabaseAnonKey: pick(
    'FARVIEW_SUPABASE_ANON_KEY',
    'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  ) || runtime.supabaseAnonKey,
  signalingUrl: pick('FARVIEW_SIGNALING_URL', 'EXPO_PUBLIC_SIGNALING_URL') || runtime.signalingUrl,
  supportEmail:
    pick('FARVIEW_SUPPORT_EMAIL', 'EXPO_PUBLIC_SUPPORT_EMAIL') ||
    publicSite.supportEmail,
};

const missing = ['supabaseUrl', 'supabaseAnonKey', 'signalingUrl'].filter(
  (key) => !config[key],
);
if (missing.length > 0) {
  console.error(
    `site:build: missing ${missing.join(', ')}. Set the FARVIEW_* or EXPO_PUBLIC_* variables.`,
  );
  process.exit(1);
}

for (const key of ['supabaseUrl', 'signalingUrl']) {
  const url = new URL(config[key]);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error(`site:build: ${key} must be an HTTPS base URL without credentials, query or fragment.`);
  }
}
// A service-role/secret key must never be copied into a public website.
if (config.supabaseAnonKey.startsWith('sb_secret_')) {
  throw new Error('site:build: refusing a Supabase secret key. Use the public anon/publishable key.');
}
if (!config.supabaseAnonKey.startsWith('sb_publishable_')) {
  try {
    const claims = JSON.parse(Buffer.from(config.supabaseAnonKey.split('.')[1], 'base64url').toString());
    if (claims.role !== 'anon') throw new Error('not anon');
  } catch {
    throw new Error('site:build: Supabase key must be a public anon JWT or publishable key.');
  }
}
if (config.supportEmail !== publicSite.supportEmail) {
  throw new Error('site:build: support email must match site/site.json and the policy. Update them together.');
}

const out = path.join(root, 'dist', 'site');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const name of fs.readdirSync(path.join(root, 'site'))) {
  if (['README.md', 'config.js', 'config.example.js', '_headers'].includes(name)) continue;
  fs.cpSync(path.join(root, 'site', name), path.join(out, name), { recursive: true });
}
fs.writeFileSync(path.join(out, '.nojekyll'), '');
const output = path.join(out, 'config.js');
fs.writeFileSync(
  output,
  `// Public browser configuration. Contains no server-side secrets.\nwindow.FARVIEW_CONFIG = ${JSON.stringify(
    config,
    null,
    2,
  )};\n`,
  'utf8',
);
console.log(`site:build: wrote ${path.relative(root, output)}`);
