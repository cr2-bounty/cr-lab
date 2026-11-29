const test = require('node:test');
const assert = require('node:assert/strict');
const { applyPromo } = require('../src/pricing.js');

test('applyPromo returns a code with its case and punctuation intact', () => {
  assert.equal(applyPromo('Summer_25-VIP'), 'Summer_25-VIP');
});

test('applyPromo preserves a space between words', () => {
  assert.equal(applyPromo('SUMMER SALE'), 'SUMMER SALE');
});

test('applyPromo trims surrounding whitespace from a code', () => {
  assert.equal(applyPromo('  SAVE20  '), 'SAVE20');
});

test('applyPromo returns an empty string for an empty or blank code', () => {
  assert.equal(applyPromo(''), '');
  assert.equal(applyPromo('   '), '');
});
