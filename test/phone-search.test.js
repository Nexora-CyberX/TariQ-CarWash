const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhoneSearch } = require('../src/phone');

test('normalizes supported Kenyan phone search formats', () => {
  assert.equal(normalizePhoneSearch('0712345678'), '254712345678');
  assert.equal(normalizePhoneSearch('+254 712 345 678'), '254712345678');
  assert.equal(normalizePhoneSearch('254712345678'), '254712345678');
  assert.equal(normalizePhoneSearch('712345678'), '254712345678');
  assert.equal(normalizePhoneSearch('0712'), '254712');
  assert.equal(normalizePhoneSearch('+254 712'), '254712');
  assert.equal(normalizePhoneSearch('712'), '254712');
});

test('does not treat names or booking IDs as phone searches', () => {
  assert.equal(normalizePhoneSearch('Test Customer'), null);
  assert.equal(normalizePhoneSearch('123'), null);
  assert.equal(normalizePhoneSearch(''), null);
});
