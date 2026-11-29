const assert = require('node:assert/strict');
const test = require('node:test');
const { applyPromo } = require('../src/pricing.js');

test('returns the promo code without a trailing newline', () => {
  assert.equal(applyPromo('SAVE-10'), 'SAVE-10');
});

test('trims surrounding spaces from a promo code', () => {
  assert.equal(applyPromo('  SAVE10  '), 'SAVE10');
});

test('returns an empty string for an empty promo code', () => {
  assert.equal(applyPromo(''), '');
});
