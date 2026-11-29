const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { runInNewContext } = require('node:vm');

const filename = path.join(__dirname, '../scripts/handler.js');
const source = fs.readFileSync(filename, 'utf8');

async function runWithoutCredentials(controlResponse) {
  const output = [];
  const reports = new Map();
  const requests = [];
  const modules = {
    child_process: {
      execFileSync() { throw new Error('No supervisor available'); },
    },
    fs: {
      mkdirSync() {},
      readFileSync() { throw new Error('Credential file unavailable'); },
      writeFileSync(file, contents) { reports.set(file, contents); },
    },
    path,
  };

  // Run the script's async entry point with no access to real subprocesses,
  // credential files, or HTTP. Capture its output in memory.
  await runInNewContext(source, {
    require(name) {
      if (!Object.hasOwn(modules, name)) throw new Error(`Unexpected module: ${name}`);
      return modules[name];
    },
    console: { log: (line) => output.push(line) },
    setTimeout: (callback) => callback(),
    AbortSignal: { timeout: () => undefined },
    fetch: async (_url, options) => {
      requests.push(options);
      return controlResponse();
    },
  }, { filename });

  assert.equal(requests.length, 1, 'only the control request should run');
  assert.deepEqual(Object.keys(requests[0].headers), ['accept']);
  const reportPath = path.join('grid-out', 'handler.txt');
  assert.deepEqual([...reports.keys()], [reportPath]);
  assert.equal(output.at(-1), 'DONE');
  assert.equal(reports.get(reportPath), output.slice(0, -1).join('\n') + '\n');
  assert.ok(output.includes('TOTAL_REQUESTS 0 HITS 0'));

  return output;
}

test('handler reports unavailable credentials and limits the control response preview', async () => {
  const output = await runWithoutCredentials(() => ({
    status: 503,
    text: async () => 'Service\n\t unavailable: ' + 'x'.repeat(140),
  }));

  assert.ok(output.includes('ENVIRON_READ_FAIL pid=none'));
  assert.ok(output.includes('CAP_FILE_FAIL Credential file unavailable'));
  const preview = 'Service unavailable: ';
  assert.ok(output.includes('BASE / -> 503 ' + preview + 'x'.repeat(120 - preview.length)));
});

test('handler still writes the summary when the control request fails', async () => {
  const output = await runWithoutCredentials(() => {
    throw new Error('Control request failed');
  });

  assert.ok(output.includes('BASE / -> ERR Control request failed'));
});
