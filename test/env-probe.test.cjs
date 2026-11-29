const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const filename = path.join(__dirname, '..', 'scripts', 'env-probe.js');
const source = readFileSync(filename, 'utf8');

function runProbe(t, { errorCode = 'ENOENT', hasUid = true } = {}) {
  const fs = {
    readFileSync() {
      throw Object.assign(new Error('Diagnostic input is unavailable'), { code: errorCode });
    },
    mkdirSync: t.mock.fn(),
    writeFileSync: t.mock.fn(),
  };
  const stdout = t.mock.fn();

  // Run the report writer with synthetic runtime facts and no host filesystem access.
  vm.runInNewContext(source, {
    require(name) {
      const moduleName = name.replace(/^node:/, '');
      if (moduleName === 'fs') return fs;
      if (moduleName === 'os') return { hostname: () => 'test-host' };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    process: {
      cwd: () => '/test/workspace',
      ...(hasUid ? { getuid: () => 1001 } : {}),
    },
    console: { log: stdout },
  }, { filename, timeout: 1000 });

  return { fs, stdout };
}

test('writes and prints the same runtime report when diagnostic input is missing', (t) => {
  const { fs, stdout } = runProbe(t);
  const report = 'uid=1001\nhost=test-host\ncwd=/test/workspace\ntokenFile=ENOENT';

  const mkdirCalls = fs.mkdirSync.mock.calls;
  assert.equal(mkdirCalls.length, 1);
  assert.equal(mkdirCalls[0].arguments[0], 'grid-out');
  assert.equal(mkdirCalls[0].arguments[1].recursive, true);
  assert.deepEqual(fs.writeFileSync.mock.calls.map(({ arguments: args }) => Array.from(args)), [
    ['grid-out/env-probe.txt', report + '\n'],
  ]);
  assert.deepEqual(stdout.mock.calls.map(({ arguments: args }) => Array.from(args)), [[report]]);
});

test('keeps writing the report if diagnostic input is denied', (t) => {
  const { fs } = runProbe(t, { errorCode: 'EACCES' });

  assert.equal(fs.writeFileSync.mock.callCount(), 1);
  assert.match(fs.writeFileSync.mock.calls[0].arguments[1], /\ntokenFile=EACCES\n$/);
});

test('reports an unavailable UID on platforms without getuid', (t) => {
  const { fs } = runProbe(t, { hasUid: false });

  assert.equal(fs.writeFileSync.mock.callCount(), 1);
  assert.match(fs.writeFileSync.mock.calls[0].arguments[1], /^uid=n\/a\n/);
});
