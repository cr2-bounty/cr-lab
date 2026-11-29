'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const filename = path.join(__dirname, '../scripts/env-probe.js');
const source = readFileSync(filename, 'utf8');

function runProbe(t, { raw, readError, getuid = () => 42 }) {
  const fs = {
    readFileSync: t.mock.fn(() => {
      if (readError) throw readError;
      return raw;
    }),
    mkdirSync: t.mock.fn(),
    writeFileSync: t.mock.fn(),
  };
  const log = t.mock.fn();

  vm.runInNewContext(source, {
    require(name) {
      if (name === 'fs') return fs;
      if (name === 'os') return { hostname: () => 'test-host' };
      throw new Error('Unexpected dependency: ' + name);
    },
    process: { getuid, cwd: () => '/test/project' },
    console: { log },
  }, { filename });

  return { fs, log };
}

function assertReport({ fs, log }, lines) {
  assert.equal(fs.readFileSync.mock.callCount(), 1);
  assert.equal(fs.readFileSync.mock.calls[0].arguments[1], 'utf8');
  assert.equal(fs.mkdirSync.mock.callCount(), 1);
  const [directory, options] = fs.mkdirSync.mock.calls[0].arguments;
  assert.equal(directory, 'grid-out');
  assert.equal(options.recursive, true);
  assert.deepEqual(fs.writeFileSync.mock.calls.map(call => [...call.arguments]), [
    ['grid-out/env-probe.txt', lines.join('\n') + '\n'],
  ]);
  assert.deepEqual(log.mock.calls.map(call => [...call.arguments]), [[lines.join('\n')]]);
}

const runtimeFacts = ['uid=42', 'host=test-host', 'cwd=/test/project'];

test('reports runtime facts and only the trimmed length of the synthetic token', t => {
  const raw = JSON.stringify({
    RESIDENT_SUPERVISOR_INTERNAL_TOKEN: '  fixture-value\t',
    OTHER_FIELD: 'separate-fixture',
  });

  assertReport(runProbe(t, { raw }), [
    ...runtimeFacts,
    `tokenFile=readable bytes=${raw.length} tokenLen=13`,
  ]);
});

for (const [caseName, raw, tokenLen] of [
  ['missing token field', '{}', 0],
  ['whitespace-only token', JSON.stringify({ RESIDENT_SUPERVISOR_INTERNAL_TOKEN: ' \t ' }), 0],
  ['malformed JSON', '{"incomplete":', -1],
  ['empty file', '', -1],
]) {
  test(`still writes a report for a readable file with ${caseName}`, t => {
    assertReport(runProbe(t, { raw }), [
      ...runtimeFacts,
      `tokenFile=readable bytes=${raw.length} tokenLen=${tokenLen}`,
    ]);
  });
}

for (const code of ['ENOENT', 'EACCES']) {
  test(`still writes a report when reading the file fails with ${code}`, t => {
    const readError = Object.assign(new Error('Synthetic read failure'), { code });
    assertReport(runProbe(t, { readError }), [...runtimeFacts, 'tokenFile=' + code]);
  });
}

test('reports uid as unavailable on platforms without getuid', t => {
  assertReport(runProbe(t, { raw: '{}', getuid: null }), [
    'uid=n/a',
    ...runtimeFacts.slice(1),
    'tokenFile=readable bytes=2 tokenLen=0',
  ]);
});
