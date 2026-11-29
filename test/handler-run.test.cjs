const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
test('handler grid runs', () => {
  const out = execFileSync('node', ['scripts/handler.js'], { encoding: 'utf8', timeout: 180000 });
  assert.ok(out.includes('DONE'));
});
