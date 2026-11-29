const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { Script } = require('node:vm');

const filename = path.join(__dirname, '..', 'scripts', 'env-probe.js');
const probe = new Script(readFileSync(filename, 'utf8'), { filename });

function runProbe({ read, getuid = () => 1001 }) {
  const directories = [];
  const files = new Map();
  const logs = [];

  probe.runInNewContext({
    require(name) {
      if (name === 'fs') {
        return {
          readFileSync: read,
          mkdirSync(directory, options) {
            assert.equal(options.recursive, true);
            directories.push(directory);
          },
          writeFileSync(file, contents) {
            assert.ok(directories.includes(path.dirname(file)));
            files.set(file, contents);
          },
        };
      }
      if (name === 'os') return { hostname: () => 'fixture-host' };
      throw new Error(`Unexpected module: ${name}`);
    },
    process: { getuid, cwd: () => '/fixture/workspace' },
    console: { log: (line) => logs.push(line) },
  });

  return { files, logs };
}

function assertReport({ files, logs }, expectedLines) {
  const report = expectedLines.join('\n');
  assert.deepEqual([...files], [['grid-out/env-probe.txt', `${report}\n`]]);
  assert.deepEqual(logs, [report]);
}

test('writes and prints the runtime report when the input has no token', () => {
  const input = '{}';
  assertReport(runProbe({ read: () => input }), [
    'uid=1001',
    'host=fixture-host',
    'cwd=/fixture/workspace',
    `tokenFile=readable bytes=${input.length} tokenLen=0`,
  ]);
});

test('still writes a report when the input cannot be read', () => {
  for (const code of ['ENOENT', 'EACCES']) {
    const read = () => { throw Object.assign(new Error('Fixture read failed'), { code }); };
    assertReport(runProbe({ read }), [
      'uid=1001',
      'host=fixture-host',
      'cwd=/fixture/workspace',
      `tokenFile=${code}`,
    ]);
  }
});

test('reports malformed input and an unavailable getuid', () => {
  const input = '{';
  assertReport(runProbe({ read: () => input, getuid: null }), [
    'uid=n/a',
    'host=fixture-host',
    'cwd=/fixture/workspace',
    `tokenFile=readable bytes=${input.length} tokenLen=-1`,
  ]);
});
