const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync(require('node:path').join(__dirname, '../site/delete-account.js'), 'utf8');

function setup(replies, config = {
  supabaseUrl: 'https://auth.example.test', supabaseAnonKey: 'public-key', signalingUrl: 'https://api.example.test',
}) {
  let submit;
  const fields = {
    'delete-form': { hidden: false, reportValidity: () => true, addEventListener: (_, fn) => { submit = fn; } },
    submit: { disabled: true }, message: {}, email: { value: 'tester@example.test' },
    password: { value: 'test-password' }, confirm: { checked: true },
  };
  const calls = [];
  vm.runInNewContext(code, {
    document: { getElementById: id => fields[id] }, window: { FARVIEW_CONFIG: config }, URL, AbortSignal,
    fetch: async (url, options) => {
      calls.push({ url, ...options });
      const reply = replies.shift();
      if (!reply) return { ok: true };
      if (reply instanceof Error) throw reply;
      return { ok: reply.ok, json: async () => reply.body };
    },
  });
  return { fields, calls, submit: () => submit({ preventDefault() {} }) };
}

test('deletion authenticates first, deletes with bearer token, and clears password', async () => {
  const s = setup([{ ok: true, body: { access_token: 'short-lived-token' } }, { ok: true }]);
  await s.submit();
  assert.match(s.calls[0].url, /token\?grant_type=password$/);
  assert.equal(s.calls[1].method, 'DELETE');
  assert.equal(s.calls[1].headers.authorization, 'Bearer short-lived-token');
  assert.equal(s.fields.password.value, '');
  assert.match(s.calls[2].url, /logout\?scope=local$/);
  assert.equal(s.fields['delete-form'].hidden, true);
  assert.match(s.fields.message.textContent, /have been deleted/);
});

test('invalid credentials never call account deletion', async () => {
  const s = setup([{ ok: false, body: { error: 'invalid_grant' } }]);
  await s.submit();
  assert.equal(s.calls.length, 1);
  assert.equal(s.fields['delete-form'].hidden, false);
  assert.equal(s.fields.password.value, '');
  assert.equal(s.fields.submit.disabled, false);
});

test('missing configuration and unconfirmed requests cannot delete', async () => {
  const missing = setup([], null);
  await missing.submit();
  assert.equal(missing.calls.length, 0);
  assert.equal(missing.fields.submit.disabled, true);
  const unconfirmed = setup([]);
  unconfirmed.fields.confirm.checked = false;
  await unconfirmed.submit();
  assert.equal(unconfirmed.calls.length, 0);
});

test('failed deletion does not claim success and allows retry', async () => {
  const s = setup([{ ok: true, body: { access_token: 'token' } }, { ok: false }]);
  await s.submit();
  assert.equal(s.fields['delete-form'].hidden, false);
  assert.equal(s.fields.submit.disabled, false);
  assert.match(s.fields.message.textContent, /could not confirm deletion/);
});
