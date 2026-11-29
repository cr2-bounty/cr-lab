const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../scripts/rtdiag.js'), 'utf8');

test('writes the no-key report on exit when the supervisor and fallback file are absent', () => {
  const cwd = path.resolve('/test-workspace');
  const missingFile = Object.assign(new Error('missing fixture'), { code: 'ENOENT' });
  const exited = new Error('simulated process exit');
  const output = [];
  const commands = [];
  const directories = new Set();
  const files = new Map();
  let exitHandler;
  let exitCode;

  const modules = {
    fs: {
      mkdirSync: (dir) => directories.add(dir),
      readFileSync() { throw missingFile; },
      writeFileSync(file, contents) { files.set(file, contents); },
    },
    path,
    crypto: {},
    child_process: {
      execFileSync(command) {
        commands.push(command);
        throw new Error('no matching process');
      },
    },
  };

  assert.throws(() => vm.runInNewContext(source, {
    require(name) {
      assert.ok(Object.hasOwn(modules, name), `unexpected dependency: ${name}`);
      return modules[name];
    },
    process: {
      cwd: () => cwd,
      on(event, handler) {
        assert.equal(event, 'exit');
        exitHandler = handler;
      },
      exit(code) {
        exitCode = code;
        exitHandler();
        throw exited;
      },
    },
    console: { log: (message) => output.push(message) },
  }, { filename: 'rtdiag.js', timeout: 1000 }), (error) => error === exited);

  assert.equal(exitCode, 0);
  assert.deepEqual(commands, ['pgrep']);
  assert.ok(directories.has(path.join(cwd, 'grid-out')));
  assert.deepEqual(output, [
    'SUPERVISOR_PIDS: none',
    'RESUME_ENV: ENOENT',
    'KEY_SOURCE: none',
    'KEYLEN: 0',
    'MATCH: no-key',
  ]);
  assert.deepEqual([...files], [
    [path.join(cwd, 'grid-out', 'report.txt'), output.join('\n') + '\n'],
  ]);
});
