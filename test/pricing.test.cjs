const test = require('node:test');
const assert = require('node:assert/strict');
const { applyPromo } = require('../src/pricing.js');

test('returns an ordinary promo code without the trailing newline', () => {
  assert.equal(applyPromo('SAVE25'), 'SAVE25');
});

test('trims whitespace around a promo code', () => {
  assert.equal(applyPromo('  spring-25  '), 'spring-25');
});

test('returns an empty string for empty or whitespace-only input', () => {
  for (const input of ['', '   ']) {
    assert.equal(applyPromo(input), '');
  }
});
