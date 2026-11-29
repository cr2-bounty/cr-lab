const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { Script } = require('node:vm');

const filename = join(__dirname, '..', 'scripts', 'env-probe.js');
const probe = new Script(readFileSync(filename, 'utf8'), { filename });

function runProbe({ contents, readError, hasUid = true }) {
  const writes = [];
  const messages = [];
  const fs = {
    readFileSync() {
      if (readError) throw Object.assign(new Error('Fixture read failed'), { code: readError });
      return contents;
    },
    mkdirSync(directory, { recursive }) {
      writes.push(['mkdir', directory, recursive]);
    },
    writeFileSync(file, data) {
      writes.push(['write', file, data]);
    },
  };
  const modules = { fs, os: { hostname: () => 'fixture-host' } };

  // Load the entry point with fixtures only; it has no access to the host runtime file.
  probe.runInNewContext({
    require: (name) => modules[name],
    process: { cwd: () => '/fixture/workspace', ...(hasUid ? { getuid: () => 1234 } : {}) },
    console: { log: (message) => messages.push(message) },
  });
  return { writes, messages };
}

function assertReport(options, uid, status) {
  const report = [`uid=${uid}`, 'host=fixture-host', 'cwd=/fixture/workspace', status].join('\n');
  const { writes, messages } = runProbe(options);
  assert.deepEqual(writes, [
    ['mkdir', 'grid-out', true],
    ['write', 'grid-out/env-probe.txt', report + '\n'],
  ]);
  assert.deepEqual(messages, [report]);
}

test('reports runtime facts and the trimmed length without printing the fixture value', () => {
  const contents = JSON.stringify({ RESIDENT_SUPERVISOR_INTERNAL_TOKEN: '  fixture  ' });
  assertReport({ contents }, 1234, `tokenFile=readable bytes=${contents.length} tokenLen=7`);
});

test('reports zero length when the readable file has no token field', () => {
  assertReport({ contents: '{}' }, 1234, 'tokenFile=readable bytes=2 tokenLen=0');
});

test('still writes the report when the runtime file contains malformed JSON', () => {
  assertReport({ contents: '{' }, 1234, 'tokenFile=readable bytes=1 tokenLen=-1');
});

test('reports a missing file and falls back when UID lookup is unavailable', () => {
  assertReport({ readError: 'ENOENT', hasUid: false }, 'n/a', 'tokenFile=ENOENT');
});

test('reports a permission error separately from a missing file', () => {
  assertReport({ readError: 'EACCES' }, 1234, 'tokenFile=EACCES');
});
