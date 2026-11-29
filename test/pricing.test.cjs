const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const test = require('node:test');

test('applyPromo normalizes command output', async (t) => {
  const exec = t.mock.method(childProcess, 'execSync', () => {
    assert.fail('Unexpected shell call');
  });
  // Load after stubbing because pricing captures execSync during import.
  const { applyPromo } = require('../src/pricing.js');

  await t.test('returns the promo code without surrounding whitespace', () => {
    exec.mock.mockImplementationOnce(() => Buffer.from('  SUMMER25\r\n'));
    assert.equal(applyPromo('SUMMER25'), 'SUMMER25');
  });

  await t.test('returns an empty string for blank output', () => {
    exec.mock.mockImplementationOnce(() => Buffer.from('\n'));
    assert.equal(applyPromo(''), '');
  });

  await t.test('propagates a command failure', () => {
    const failure = new Error('Command failed');
    exec.mock.mockImplementationOnce(() => { throw failure; });
    assert.throws(() => applyPromo('SUMMER25'), (error) => error === failure);
  });
});
