const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const probePath = path.join(__dirname, '../scripts/env-probe.js');
const probe = new vm.Script(fs.readFileSync(probePath, 'utf8'), { filename: probePath });

function runProbe(readFixture, getuid) {
  const directories = new Set();
  const files = new Map();
  const messages = [];
  const modules = {
    fs: {
      // The script may only read the fixture supplied by the test.
      readFileSync: readFixture,
      mkdirSync(directory) {
        directories.add(directory);
      },
      writeFileSync(file, contents) {
        assert.ok(directories.has(path.dirname(file)), 'creates the report directory before writing');
        files.set(file, contents);
      },
    },
    os: { hostname: () => 'test-host' },
  };

  probe.runInNewContext({
    require(name) {
      assert.ok(Object.hasOwn(modules, name), `unexpected module: ${name}`);
      return modules[name];
    },
    process: { getuid, cwd: () => '/test/workspace' },
    console: { log: message => messages.push(message) },
  }, { timeout: 1000 });

  assert.equal(files.size, 1);
  const report = files.get('grid-out/env-probe.txt');
  assert.equal(typeof report, 'string');
  assert.ok(report.endsWith('\n'), 'the report ends with a newline');
  assert.deepEqual(messages, [report.slice(0, -1)], 'stdout matches the report');
  return report.slice(0, -1).split('\n');
}

test('writes runtime details and a summary without exposing fixture contents', () => {
  const fixture = '{"unrelated":"fixture-only value"}';
  assert.deepEqual(runProbe(() => fixture, () => 0), [
    'uid=0',
    'host=test-host',
    'cwd=/test/workspace',
    `tokenFile=readable bytes=${fixture.length} tokenLen=0`,
  ]);
});

test('still writes a report if the diagnostics file is missing or unreadable', () => {
  for (const code of ['ENOENT', 'EACCES']) {
    assert.deepEqual(runProbe(() => {
      throw Object.assign(new Error('fixture path must not appear in the report'), { code });
    }), [
      'uid=n/a',
      'host=test-host',
      'cwd=/test/workspace',
      `tokenFile=${code}`,
    ]);
  }
});

test('distinguishes malformed JSON from a missing value in readable JSON', () => {
  const fixture = '{"broken":';
  const lines = runProbe(() => fixture, () => 1000);
  assert.equal(lines.find(line => line.startsWith('tokenFile=')),
    `tokenFile=readable bytes=${fixture.length} tokenLen=-1`);
});
