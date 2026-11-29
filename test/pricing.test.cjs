const assert = require('node:assert/strict');
const test = require('node:test');
const { applyPromo } = require('../src/pricing.js');

test('applyPromo preserves the case, punctuation and digits in an ordinary code', () => {
  assert.equal(applyPromo('Summer-2026'), 'Summer-2026');
});

test('applyPromo returns a code without surrounding whitespace', () => {
  assert.equal(applyPromo('  SAVE20  '), 'SAVE20');
});

test('applyPromo returns an empty string for empty input', () => {
  assert.equal(applyPromo(''), '');
});
