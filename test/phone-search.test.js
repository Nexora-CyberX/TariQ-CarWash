/**
 * @file Kenyan phone search normalization regression tests.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhoneSearch } = require('../src/phone');

/**
 * Regression scenario: normalizes supported Kenyan phone search formats.
 * @returns {void}
 */
test('normalizes supported Kenyan phone search formats', () => {
  assert.equal(normalizePhoneSearch('0712345678'), '254712345678');
  assert.equal(normalizePhoneSearch('+254 712 345 678'), '254712345678');
  assert.equal(normalizePhoneSearch('254712345678'), '254712345678');
  assert.equal(normalizePhoneSearch('712345678'), '254712345678');
  assert.equal(normalizePhoneSearch('0712'), '254712');
  assert.equal(normalizePhoneSearch('+254 712'), '254712');
  assert.equal(normalizePhoneSearch('712'), '254712');
});

/**
 * Regression scenario: does not treat names or booking IDs as phone searches.
 * @returns {void}
 */
test('does not treat names or booking IDs as phone searches', () => {
  assert.equal(normalizePhoneSearch('Test Customer'), null);
  assert.equal(normalizePhoneSearch('123'), null);
  assert.equal(normalizePhoneSearch(''), null);
});
