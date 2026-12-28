/** @file Safaricom Daraja M-PESA Express adapter. Sandbox by default; never log credentials. */

/** @returns {Object} Validated environment configuration. @throws {Error} If not ready for safe STK calls. */

function configuration() {
  const mode = process.env.MPESA_ENV || 'sandbox', shortcode = process.env.MPESA_SHORTCODE || '', partyB = process.env.MPESA_PARTY_B || shortcode;
  if (!['sandbox', 'live'].includes(mode) || (mode === 'live' && process.env.MPESA_ENABLE_LIVE !== 'true')) throw Error('M-PESA live payments are disabled.');
  const c = { mode, shortcode, partyB, type: process.env.MPESA_TRANSACTION_TYPE || 'CustomerPayBillOnline', key: process.env.MPESA_CONSUMER_KEY, secret: process.env.MPESA_CONSUMER_SECRET, passkey: process.env.MPESA_PASSKEY, base: mode === 'live' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke' };
  let url; try { url = new URL(process.env.PUBLIC_BASE_URL); } catch { throw Error('Configure PUBLIC_BASE_URL for the HTTPS callback.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !/^[0-9]{5,7}$/.test(shortcode) || !/^[0-9]{5,7}$/.test(partyB) || !c.key || !c.secret || !c.passkey || !['CustomerPayBillOnline', 'CustomerBuyGoodsOnline'].includes(c.type)) throw Error('M-PESA is not configured.');
  c.publicBase = url.origin; return c;
}

/** @param {Date} [now] - Date instant. @returns {string} Nairobi YYYYMMDDHHmmss Daraja timestamp. */

function timestamp(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  return ['year', 'month', 'day', 'hour', 'minute', 'second'].map(k => parts.find(p => p.type === k).value).join('');
}
/** @param {Object} c - Provider configuration. @returns {Promise<string>} OAuth access token. */
async function accessToken(c) {
  const r = await fetch(c.base + '/oauth/v1/generate?grant_type=client_credentials', { headers: { Authorization: 'Basic ' + Buffer.from(c.key + ':' + c.secret).toString('base64') }, signal: AbortSignal.timeout(10000) });
  const body = await r.json(); if (!r.ok || typeof body.access_token !== 'string') throw Error('Daraja authentication failed.'); return body.access_token;
}
/** Check only sandbox OAuth credentials, even before a callback domain is configured.
 * @returns {Promise<void>} Resolves when authentication succeeds; never sends an STK prompt.
 * @throws {Error} If live mode is enabled, credentials are missing, or authentication fails.
 */
async function checkSandboxAuthentication() {
  if ((process.env.MPESA_ENV || 'sandbox') !== 'sandbox' || process.env.MPESA_ENABLE_LIVE === 'true') throw Error('Set MPESA_ENV=sandbox and MPESA_ENABLE_LIVE=false before testing.');
  const key = process.env.MPESA_CONSUMER_KEY, secret = process.env.MPESA_CONSUMER_SECRET;
  if (!key || !secret) throw Error('Configure MPESA_CONSUMER_KEY and MPESA_CONSUMER_SECRET in your private .env.');
  await accessToken({ base: 'https://sandbox.safaricom.co.ke', key, secret });
}
/** @param {Object} c - Provider configuration. @param {string} endpoint - Fixed provider endpoint. @param {Object} data - Request payload. */
async function post(c, endpoint, data) {
  let token; try { token = await accessToken(c); } catch (error) { error.notSent = true; throw error; }
  const now = timestamp(), password = Buffer.from(c.shortcode + c.passkey + now).toString('base64');
  const r = await fetch(c.base + endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ BusinessShortCode: c.shortcode, Password: password, Timestamp: now, ...data }), signal: AbortSignal.timeout(15000) });
  const body = await r.json(); return { ok: r.ok, body };
}
/** Initialize a single exact whole-KES STK push. The response is not proof of payment. */
async function initiate(c, { amount, phone, reference, callback }) {
  if (!Number.isSafeInteger(amount) || amount < 1 || !/^254[17]\d{8}$/.test(phone)) throw Error('Invalid M-PESA request.');
  return post(c, '/mpesa/stkpush/v1/processrequest', { TransactionType: c.type, Amount: amount, PartyA: phone, PartyB: c.partyB, PhoneNumber: phone, CallBackURL: callback, AccountReference: reference, TransactionDesc: 'Wash booking' });
}
/** Independently query an existing STK checkout against Daraja. */
async function queryCheckout(c, checkoutId) { return post(c, '/mpesa/stkpushquery/v1/query', { CheckoutRequestID: checkoutId }); }
module.exports = { configuration, timestamp, initiate, queryCheckout, checkSandboxAuthentication };
