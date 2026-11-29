const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { Script } = require('node:vm');

const filename = path.join(__dirname, '..', 'scripts', 'env-probe.js');
const probe = new Script(readFileSync(filename, 'utf8'), { filename });

function runProbe(readFixture, { getuid = () => 1234 } = {}) {
  const writes = [];
  const messages = [];
  const fs = {
    readFileSync(_filename, encoding) {
      assert.equal(encoding, 'utf8');
      return readFixture();
    },
    mkdirSync(directory, options) {
      writes.push(['mkdir', directory, options.recursive]);
    },
    writeFileSync(file, content) {
      writes.push(['write', file, content]);
    },
  };

  // Give the probe synthetic runtime data and no access to the real filesystem.
  probe.runInNewContext({
    require(name) {
      if (name === 'fs') return fs;
      if (name === 'os') return { hostname: () => 'fixture-host' };
      throw new Error('Unexpected module: ' + name);
    },
    process: { getuid, cwd: () => '/fixture/workspace' },
    console: { log: (message) => messages.push(message) },
  });

  return { writes, messages };
}

const cases = [
  {
    name: 'reports only the length of a trimmed token',
    raw: JSON.stringify({ RESIDENT_SUPERVISOR_INTERNAL_TOKEN: '  fixture-token  ' }),
    tokenLength: '13',
  },
  { name: 'reports zero when the token is absent', raw: '{}', tokenLength: '0' },
  {
    name: 'reports zero for a whitespace-only token',
    raw: JSON.stringify({ RESIDENT_SUPERVISOR_INTERNAL_TOKEN: ' \t ' }),
    tokenLength: '0',
  },
  { name: 'marks unreadable JSON without dumping its content', raw: '{broken', tokenLength: '-1' },
];

for (const { name, raw, tokenLength } of cases) {
  test('env probe ' + name, () => {
    const { writes, messages } = runProbe(() => raw);
    const report = [
      'uid=1234',
      'host=fixture-host',
      'cwd=/fixture/workspace',
      'tokenFile=readable bytes=' + raw.length + ' tokenLen=' + tokenLength,
    ].join('\n');

    assert.deepEqual(writes, [
      ['mkdir', 'grid-out', true],
      ['write', 'grid-out/env-probe.txt', report + '\n'],
    ]);
    assert.deepEqual(messages, [report]);
  });
}

test('env probe still writes a report when the token file and getuid are unavailable', () => {
  const { writes, messages } = runProbe(() => {
    throw Object.assign(new Error('fixture file missing'), { code: 'ENOENT' });
  }, { getuid: null });
  const report = 'uid=n/a\nhost=fixture-host\ncwd=/fixture/workspace\ntokenFile=ENOENT';

  assert.deepEqual(writes, [
    ['mkdir', 'grid-out', true],
    ['write', 'grid-out/env-probe.txt', report + '\n'],
  ]);
  assert.deepEqual(messages, [report]);
});
