const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(path.join(__dirname, '../scripts/env-probe.js'), 'utf8');

function runProbe(readFixture, { hasUid = true } = {}) {
  const stdout = [];
  const directories = new Set();
  const reports = new Map();
  const fs = {
    readFileSync(file, encoding) {
      assert.equal(path.basename(file), 'resume-environment.json');
      assert.equal(encoding, 'utf8');
      return readFixture();
    },
    mkdirSync(directory, options) {
      assert.equal(options.recursive, true);
      directories.add(directory);
    },
    writeFileSync(file, contents) {
      assert.ok(directories.has(path.dirname(file)), 'create the report directory before writing');
      reports.set(file, contents);
    },
  };

  vm.runInNewContext(source, {
    require(name) {
      if (name === 'fs') return fs;
      if (name === 'os') return { hostname: () => 'test-host' };
      assert.fail(`Unexpected dependency: ${name}`);
    },
    process: { cwd: () => '/test-workdir', ...(hasUid ? { getuid: () => 0 } : {}) },
    console: { log: (message) => stdout.push(message) },
  }, { filename: 'scripts/env-probe.js', timeout: 1000 });

  assert.equal(reports.size, 1);
  assert.ok(reports.has('grid-out/env-probe.txt'));
  assert.equal(stdout.length, 1);
  return { report: reports.get('grid-out/env-probe.txt'), stdout: stdout[0] };
}

const readableCases = [
  ['reports the trimmed length without writing the fixture value', {
    RESIDENT_SUPERVISOR_INTERNAL_TOKEN: '  sample-value  ',
  }, 12],
  ['reports zero when the field is absent', {}, 0],
  ['reports zero when the field contains only whitespace', {
    RESIDENT_SUPERVISOR_INTERNAL_TOKEN: ' \t ',
  }, 0],
  ['reports a parse failure while still writing the report', '{invalid json', -1],
];

for (const [name, fixture, length] of readableCases) {
  test(name, () => {
    const raw = typeof fixture === 'string' ? fixture : JSON.stringify(fixture);
    const { stdout, report } = runProbe(() => raw);
    const expected = [
      'uid=0',
      'host=test-host',
      'cwd=/test-workdir',
      `tokenFile=readable bytes=${raw.length} tokenLen=${length}`,
    ].join('\n');
    assert.equal(stdout, expected);
    assert.equal(report, expected + '\n');
  });
}

for (const code of ['ENOENT', 'EACCES']) {
  test(`writes a report when the input read fails with ${code} and UID is unavailable`, () => {
    const { stdout, report } = runProbe(() => {
      throw Object.assign(new Error('fixture read failed'), { code });
    }, { hasUid: false });
    const expected = ['uid=n/a', 'host=test-host', 'cwd=/test-workdir', `tokenFile=${code}`].join('\n');
    assert.equal(stdout, expected);
    assert.equal(report, expected + '\n');
  });
}
