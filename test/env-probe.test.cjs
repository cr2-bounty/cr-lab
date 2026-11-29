const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { runInNewContext } = require('node:vm');

const filename = join(__dirname, '..', 'scripts', 'env-probe.js');
const source = readFileSync(filename, 'utf8');

// Run the CLI with synthetic runtime data and an in-memory filesystem.
function runProbe({ contents, errorCode, getuid }) {
  const directories = new Set();
  const files = new Map();
  const stdout = [];
  const modules = {
    fs: {
      readFileSync() {
        if (errorCode) throw Object.assign(new Error('Fixture read failed'), { code: errorCode });
        return contents;
      },
      mkdirSync(directory) {
        directories.add(directory);
      },
      writeFileSync(path, text) {
        assert.ok(directories.has('grid-out'), 'create the output directory before writing');
        files.set(path, text);
      },
    },
    os: { hostname: () => 'fixture-host' },
  };

  runInNewContext(source, {
    require(name) {
      assert.ok(Object.hasOwn(modules, name), `unexpected module: ${name}`);
      return modules[name];
    },
    process: { getuid, cwd: () => '/fixture/project' },
    console: { log: (message) => stdout.push(message) },
  }, { filename, timeout: 1000 });

  return { files, stdout };
}

test('writes the runtime report and prints the same report to stdout', () => {
  const { files, stdout } = runProbe({ contents: '{}', getuid: () => 0 });
  const expected = [
    'uid=0',
    'host=fixture-host',
    'cwd=/fixture/project',
    'tokenFile=readable bytes=2 tokenLen=0',
  ].join('\n');

  assert.deepEqual([...files], [['grid-out/env-probe.txt', `${expected}\n`]]);
  assert.deepEqual(stdout, [expected]);
});

test('reports missing UID support and a missing input file without aborting', () => {
  const { files } = runProbe({ errorCode: 'ENOENT' });

  assert.equal(files.get('grid-out/env-probe.txt'), [
    'uid=n/a',
    'host=fixture-host',
    'cwd=/fixture/project',
    'tokenFile=ENOENT',
    '',
  ].join('\n'));
});

test('distinguishes a permission error from a missing file', () => {
  const { files } = runProbe({ errorCode: 'EACCES', getuid: () => 1234 });

  assert.match(files.get('grid-out/env-probe.txt'), /^tokenFile=EACCES$/m);
});

test('still writes a report when the input is readable but malformed', () => {
  const { files } = runProbe({ contents: '{', getuid: () => 1234 });

  assert.match(files.get('grid-out/env-probe.txt'), /^tokenFile=readable bytes=1 tokenLen=-1$/m);
});
