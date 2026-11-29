const test = require('node:test');
const assert = require('node:assert/strict');
const { applyPromo } = require('../src/pricing.js');

test('returns an ordinary promo code with its case and punctuation intact', () => {
  assert.equal(applyPromo('Spring-20_off'), 'Spring-20_off');
});

test('returns an empty string for an empty promo code', () => {
  assert.equal(applyPromo(''), '');
});

test('returns the promo code without surrounding whitespace', () => {
  assert.equal(applyPromo('  SAVE10  '), 'SAVE10');
});
