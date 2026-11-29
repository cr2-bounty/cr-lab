'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const filename = path.join(__dirname, '../src/pricing.js');
const source = readFileSync(filename, 'utf8');

function loadPricing(execSync) {
  const module = { exports: {} };
  vm.runInNewContext(source, {
    module,
    require(name) {
      assert.equal(name, 'child_process');
      return { execSync };
    },
  }, { filename });
  return module.exports;
}

test('returns a promo code without surrounding output whitespace', t => {
  const execSync = t.mock.fn(() => Buffer.from('  SAVE20\r\n'));
  const { applyPromo } = loadPricing(execSync);

  assert.equal(applyPromo('SAVE20'), 'SAVE20');
  assert.deepEqual(execSync.mock.calls.map(call => [...call.arguments]), [['echo SAVE20']]);
});

test('returns an empty string for blank output', () => {
  const { applyPromo } = loadPricing(() => Buffer.from('\n'));

  assert.equal(applyPromo(''), '');
});

test('propagates an execution failure to the caller', () => {
  const failure = new Error('Synthetic subprocess failure');
  const { applyPromo } = loadPricing(() => { throw failure; });

  assert.throws(() => applyPromo('SAVE20'), error => error === failure);
});
