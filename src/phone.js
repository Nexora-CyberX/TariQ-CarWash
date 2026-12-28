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
