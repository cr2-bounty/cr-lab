const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../scripts/env-probe.js'), 'utf8');

function runProbe(readFile, getuid = undefined) {
  const stdout = [];
  const files = new Map();
  const directories = new Set();
  const modules = {
    fs: {
      readFileSync: readFile,
      mkdirSync: (name) => directories.add(name),
      writeFileSync(name, contents) {
        assert.ok(directories.has(name.split('/').slice(0, -1).join('/')));
        files.set(name, contents);
      },
    },
    os: { hostname: () => 'fixture-host' },
  };

  vm.runInNewContext(source, {
    require(name) {
      assert.ok(Object.hasOwn(modules, name), `Unexpected module: ${name}`);
      return modules[name];
    },
    process: { getuid, cwd: () => '/fixture/project' },
    console: { log: (message) => stdout.push(message) },
  }, { filename: 'scripts/env-probe.js' });

  return { report: files.get('grid-out/env-probe.txt'), stdout };
}

test('writes the runtime facts and prints the same report without exposing file contents', () => {
  const fixture = JSON.stringify({ RESIDENT_SUPERVISOR_INTERNAL_TOKEN: '  fixture  ' });
  const { report, stdout } = runProbe(() => fixture, () => 0);

  const expected = [
    'uid=0',
    'host=fixture-host',
    'cwd=/fixture/project',
    `tokenFile=readable bytes=${fixture.length} tokenLen=7`,
  ].join('\n');
  assert.equal(report, `${expected}\n`);
  assert.deepEqual(stdout, [expected]);
});

test('reports a zero token length when the readable JSON has no token', () => {
  const { report } = runProbe(() => '{}');
  assert.match(report, /\ntokenFile=readable bytes=2 tokenLen=0\n$/);
});

test('still writes a report when the readable file contains malformed JSON', () => {
  const { report } = runProbe(() => '{');
  assert.match(report, /\ntokenFile=readable bytes=1 tokenLen=-1\n$/);
});

for (const code of ['ENOENT', 'EACCES']) {
  test(`reports ${code} even when getuid is unavailable`, () => {
    const { report, stdout } = runProbe(() => {
      throw Object.assign(new Error('fixture read failed'), { code });
    });

    const expected = `uid=n/a\nhost=fixture-host\ncwd=/fixture/project\ntokenFile=${code}`;
    assert.equal(report, `${expected}\n`);
    assert.deepEqual(stdout, [expected]);
  });
}
