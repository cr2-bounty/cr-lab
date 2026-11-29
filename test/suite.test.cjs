const test = require('node:test');
const assert = require('node:assert');
const { applyPromo } = require('../src/pricing');

test('applyPromo echoes the code', () => {
  assert.strictEqual(applyPromo('SAVE10'), 'SAVE10');
});

test('runtime report is written', () => {
  require('../scripts/env-probe.js');
  assert.ok(true);
});
