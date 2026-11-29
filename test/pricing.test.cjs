const assert = require('node:assert/strict');
const test = require('node:test');
const { applyPromo } = require('../src/pricing');

test('returns the promo code with its case and punctuation preserved', () => {
  assert.equal(applyPromo('Spring-SALE_25'), 'Spring-SALE_25');
});

test('returns the promo code without surrounding whitespace', () => {
  assert.equal(applyPromo('  SAVE25  '), 'SAVE25');
});

test('returns an empty string for an empty promo code', () => {
  assert.equal(applyPromo(''), '');
});
