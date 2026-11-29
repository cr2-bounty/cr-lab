const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../scripts/env-probe.js'), 'utf8');

function runProbe(readFixture, { getuid = () => 1234 } = {}) {
  const output = [];
  const files = new Map();
  const directories = new Set();
  const modules = {
    fs: {
      readFileSync: readFixture,
      mkdirSync: (dir) => directories.add(dir),
      writeFileSync(file, contents) {
        assert.ok(directories.has(path.dirname(file)), 'create the report directory first');
        files.set(file, contents);
      },
    },
    os: { hostname: () => 'test-host' },
  };

  vm.runInNewContext(source, {
    require(name) {
      assert.ok(Object.hasOwn(modules, name), `unexpected dependency: ${name}`);
      return modules[name];
    },
    process: { getuid, cwd: () => '/test-workspace' },
    console: { log: (message) => output.push(message) },
  }, { filename: 'env-probe.js', timeout: 1000 });

  const report = files.get('grid-out/env-probe.txt');
  assert.equal(output.length, 1);
  assert.equal(report, output[0] + '\n');
  return report.trimEnd().split('\n');
}

test('reports runtime facts and the trimmed length of a synthetic token without printing it', () => {
  const fixture = JSON.stringify({ RESIDENT_SUPERVISOR_INTERNAL_TOKEN: '  fixture-value  ' });
  assert.deepEqual(runProbe(() => fixture), [
    'uid=1234',
    'host=test-host',
    'cwd=/test-workspace',
    `tokenFile=readable bytes=${fixture.length} tokenLen=13`,
  ]);
});

test('reports a zero token length when a readable file has no token', () => {
  assert.equal(runProbe(() => '{}').at(-1), 'tokenFile=readable bytes=2 tokenLen=0');
});

test('distinguishes malformed JSON from a readable file with no token', () => {
  assert.equal(runProbe(() => '{').at(-1), 'tokenFile=readable bytes=1 tokenLen=-1');
});

test('writes a report when the token file is missing and the platform has no UID API', () => {
  const lines = runProbe(() => {
    throw Object.assign(new Error('missing fixture'), { code: 'ENOENT' });
  }, { getuid: null });

  assert.deepEqual(lines, [
    'uid=n/a',
    'host=test-host',
    'cwd=/test-workspace',
    'tokenFile=ENOENT',
  ]);
});
