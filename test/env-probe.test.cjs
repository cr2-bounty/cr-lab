const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const probeSource = fs.readFileSync(
  require.resolve('../scripts/env-probe.js'),
  'utf8',
);

function runProbe({ readFileSync, getuid }) {
  const writes = new Map();
  let output;

  vm.runInNewContext(probeSource, {
    require(name) {
      if (name === 'fs') {
        return {
          readFileSync,
          mkdirSync(directory, options) {
            assert.equal(directory, 'grid-out');
            assert.equal(options.recursive, true);
          },
          writeFileSync(file, contents) {
            writes.set(file, contents);
          },
        };
      }
      if (name === 'os') return { hostname: () => 'test-host' };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    process: { cwd: () => '/fixture/checkout', getuid },
    console: { log: (message) => { output = message; } },
  });

  const report = writes.get('grid-out/env-probe.txt');
  assert.equal(writes.size, 1);
  assert.equal(report, output + '\n');
  return report;
}

test('reports a filesystem error and still writes runtime facts', () => {
  const report = runProbe({
    getuid: () => 0,
    readFileSync() {
      throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
    },
  });

  assert.equal(report, [
    'uid=0',
    'host=test-host',
    'cwd=/fixture/checkout',
    'tokenFile=EACCES',
    '',
  ].join('\n'));
});

test('reports unparseable metadata even when getuid is unavailable', () => {
  const invalidJson = '{';
  const report = runProbe({ readFileSync: () => invalidJson });

  assert.match(report, /^uid=n\/a$/m);
  assert.match(report, /^tokenFile=readable bytes=1 tokenLen=-1$/m);
});

test('reports absent token metadata for a readable empty object', () => {
  const report = runProbe({
    getuid: () => 1000,
    readFileSync: () => '{}',
  });

  assert.match(report, /^tokenFile=readable bytes=2 tokenLen=0$/m);
});

test('keeps the contents of readable metadata out of the report', () => {
  const fixture = '{"note":"private fixture text"}';
  const report = runProbe({
    getuid: () => 1000,
    readFileSync: () => fixture,
  });

  assert.match(report, new RegExp(`^tokenFile=readable bytes=${fixture.length} tokenLen=0$`, 'm'));
  assert.doesNotMatch(report, /private fixture text/);
});
