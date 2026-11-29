const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const test = require('node:test');

test('applyPromo returns the promo code without command output whitespace', async (t) => {
  const exec = t.mock.method(childProcess, 'execSync', () => Buffer.from('  SUMMER25\n'));
  const { applyPromo } = require('../src/pricing.js');

  await t.test('returns a normal promo code', () => {
    assert.equal(applyPromo('SUMMER25'), 'SUMMER25');
    assert.equal(exec.mock.callCount(), 1);
  });

  await t.test('returns an empty string when the output is blank', () => {
    exec.mock.mockImplementationOnce(() => Buffer.from('\n'));
    assert.equal(applyPromo(''), '');
    assert.equal(exec.mock.callCount(), 2);
  });
});
