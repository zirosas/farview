// Post sign-in landing rules: a saved mode chooses the role, an explicit
// deep-link target wins, and with no saved mode the user picks a mode.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function load(sourcePath) {
  const source = fs.readFileSync(path.join(root, sourcePath), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports }, { filename: sourcePath });
  return exports;
}

const { postSignInDestination } = load('src/auth/landing.ts');

test('saved viewer mode lands on Home', () => {
  assert.equal(postSignInDestination('viewer'), '/home');
});

test('saved camera mode lands on the camera screen', () => {
  assert.equal(postSignInDestination('camera'), '/camera');
});

test('no saved mode opens the mode chooser', () => {
  assert.equal(postSignInDestination(''), '/mode');
});

test('an explicit deep-link target wins over the saved mode', () => {
  assert.equal(postSignInDestination('viewer', '/camera-pair'), '/camera-pair');
  assert.equal(postSignInDestination('camera', '/pair?token=abc'), '/pair?token=abc');
  assert.equal(postSignInDestination('camera', '   '), '/camera');
});
