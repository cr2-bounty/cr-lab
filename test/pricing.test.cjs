const assert = require('node:assert/strict');
const test = require('node:test');
const { applyPromo } = require('../src/pricing.js');

test('returns a promo code as a string and preserves leading zeroes', () => {
  assert.equal(applyPromo('SAVE20'), 'SAVE20');
  assert.equal(applyPromo('0010'), '0010');
});

test('trims surrounding whitespace from a promo code', () => {
  assert.equal(applyPromo('  Summer-Sale  '), 'Summer-Sale');
});

test('returns an empty string for a blank promo code', () => {
  assert.equal(applyPromo(''), '');
  assert.equal(applyPromo('   '), '');
});
