const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

function build(overrides) {
  return spawnSync(process.execPath, ['scripts/build-site.mjs'], {
    cwd: path.join(__dirname, '..'), encoding: 'utf8',
    env: {
      ...process.env,
      FARVIEW_SUPABASE_URL: 'https://auth.example.test',
      FARVIEW_SIGNALING_URL: 'https://api.example.test',
      FARVIEW_SUPPORT_EMAIL: 'zirosas@gmail.com',
      FARVIEW_SUPABASE_ANON_KEY: 'sb_publishable_test-only-public-key',
      ...overrides,
    },
  });
}

test('public site build rejects secret and service-role keys without disclosing them', () => {
  for (const key of ['sb_secret_test-only-secret', `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.x`]) {
    const result = build({ FARVIEW_SUPABASE_ANON_KEY: key });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /refusing|public anon/i);
    assert.equal(result.stderr.includes(key), false);
  }
});

test('public site build rejects insecure endpoints', () => {
  const result = build({ FARVIEW_SIGNALING_URL: 'http://api.example.test' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /HTTPS base URL/);
});
