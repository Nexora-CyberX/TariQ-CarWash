/**
 * @file Normalize Kenyan phone prefixes for staff search.
 */
/**
 * Normalize supported full or partial Kenyan mobile numbers; return null for non-phone search text.
 * @param {unknown} value - Candidate phone search input.
 * @returns {string|null}
 */
function normalizePhoneSearch(value) {
  if (typeof value !== 'string') return null;
  if (!/^[+\d\s().-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, '');
  if (/^0[17]\d{0,8}$/.test(digits)) return '254' + digits.slice(1);
  if (/^254[17]\d{0,8}$/.test(digits)) return digits;
  if (/^7\d{0,8}$/.test(digits)) return '254' + digits;
  return null;
}

module.exports = { normalizePhoneSearch };
