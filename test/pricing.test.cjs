const assert = require('node:assert/strict');
const { test } = require('node:test');
const { applyPromo } = require('../src/pricing.js');

test('returns an ordinary promo code with its case and punctuation intact', () => {
  assert.equal(applyPromo('Spring_25-VIP'), 'Spring_25-VIP');
});

test('trims surrounding whitespace in a promo code', () => {
  assert.equal(applyPromo('  SAVE10  '), 'SAVE10');
});

test('returns an empty string for empty or whitespace-only input', () => {
  assert.equal(applyPromo(''), '');
  assert.equal(applyPromo('   '), '');
});
