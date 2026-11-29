const test = require('node:test');
const assert = require('node:assert/strict');
const { applyPromo } = require('../src/pricing.js');

test('returns an ordinary promo code without a trailing newline', () => {
  assert.equal(applyPromo('SUMMER-25'), 'SUMMER-25');
});

test('returns a trimmed promo code when surrounded by whitespace', () => {
  assert.equal(applyPromo('  SUMMER-25  '), 'SUMMER-25');
});

test('returns an empty string for an empty promo code', () => {
  assert.equal(applyPromo(''), '');
});
