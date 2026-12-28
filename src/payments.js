/** @file Secure M-PESA checkout links, persisted charge intents, verification and financial summaries. */
const express = require('express');
const crypto = require('node:crypto');
const pool = require('./config/database');
const mpesa = require('./mpesa');
const router = express.Router();
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const token = () => crypto.randomBytes(32).toString('hex');
const active = ['initiating', 'pending', 'uncertain'];
/** Compute the payable amount from an immutable quote and verified collections. */
function amountDue(total, percent, preference, paid, choice) {
  const balance = total - paid;
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(paid) || !Number.isInteger(percent) || percent < 1 || percent > 99 || paid < 0 || balance <= 0 || !['deposit', 'full', 'balance'].includes(choice)) return null;
  if (paid > 0) return choice === 'balance' || choice === 'full' ? { amount: balance, purpose: 'balance' } : null;
  if (choice === 'deposit' && preference === 'deposit') return { amount: Math.min(total, Math.ceil(total * percent / 100)), purpose: 'deposit' };
  if (choice === 'full') return { amount: total, purpose: 'full' };
  return null;
}
/** Issue an expiring and unguessable customer link only after a staff-confirmed reservation.
 * @param {string|number} id - Booking ID. @returns {Promise<string|null>} Checkout URL, or null if not authorized.
 */
async function issueLink(id) {
  const key = token();
  const r = await pool.query(`UPDATE booking_requests SET payment_access_hash=$2,payment_access_expires_at=now()+interval '7 days'
    WHERE id=$1 AND payment_authorized_at IS NOT NULL AND status IN ('confirmed','in_progress','completed') RETURNING id`, [id, hash(key)]);
  if (!r.rowCount) return null;
  let origin = ''; try { origin = mpesa.configuration().publicBase; } catch { /* Local preview when provider configuration is missing. */ }
  return origin + '/payment.html#' + key;
}
/** Look up a payment-link token, locking the booking for charge creation if requested. */
async function authorized(db, key, lock = false) {
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) return null;
  const { rows: [b] } = await db.query(`SELECT id,customer_name,phone,status,estimated_total,deposit_percent,payment_preference,payment_authorized_at
    FROM booking_requests WHERE payment_access_hash=$1 AND payment_access_expires_at>now()`+ (lock ? ' FOR UPDATE' : ''), [hash(key)]);
  return b || null;
}
/** Return a minimal receipt-safe representation, never exposing checkout credentials or payer phone. */
function publicAttempt(a) { return { id: a.id, amount: a.amount_kes, purpose: a.purpose, mode: a.mode, status: a.status, verifiedAt: a.verified_at }; }
/** Sum verified provider queries by mode (sandbox never counts as live collections). */
async function attempts(db, id) { return (await db.query('SELECT * FROM payment_attempts WHERE booking_id=$1 ORDER BY created_at DESC', [id])).rows; }
/** Verify via an authenticated provider query; neither a callback nor a client can claim success directly. */
async function reconcile(id) {
  const c = mpesa.configuration();
  const { rows: [a] } = await pool.query(`UPDATE payment_attempts SET last_checked_at=now() WHERE id=$1 AND status IN ('pending','uncertain') AND checkout_id IS NOT NULL AND mode=$2 AND shortcode=$3
    AND (last_checked_at IS NULL OR last_checked_at<now()-interval '8 seconds') RETURNING *`, [id, c.mode, c.shortcode]);
  if (!a) return;
  try {
    const { ok, body: q } = await mpesa.queryCheckout(c, a.checkout_id);
    // Daraja Express Query authenticates the known checkout. Require its returned IDs to match before verifying.
    if (!ok || String(q.ResponseCode) !== '0' || q.CheckoutRequestID !== a.checkout_id || q.MerchantRequestID !== a.merchant_request_id) return;
    const code = String(q.ResultCode);
    if (code === '0') await pool.query(`UPDATE payment_attempts SET status='succeeded',result_code=$2,verified_at=now() WHERE id=$1 AND status IN ('pending','uncertain')`, [id, code]);
    else if (code === '1032') await pool.query(`UPDATE payment_attempts SET status='failed',result_code=$2,verified_at=now() WHERE id=$1 AND status IN ('pending','uncertain')`, [id, code]);
    // Other/ambiguous codes remain pending for reconciliation rather than permitting a duplicate payment.
  } catch { /* Provider/network errors are not evidence of failure or success. */ }
}
/** Customer payment session: verify pending attempts on demand and report quote/balance. */
router.post('/status', async (req, res) => {
  res.set('Cache-Control', 'no-store'); const b = await authorized(pool, req.body?.token); if (!b) return res.sendStatus(404);
  let rows = await attempts(pool, b.id); const pending = rows.find(a => active.includes(a.status) && a.checkout_id);
  if (pending) { try { await reconcile(pending.id); } catch { } rows = await attempts(pool, b.id); }
  let ready = false, mode = process.env.MPESA_ENV || 'sandbox'; try { mode = mpesa.configuration().mode; ready = true; } catch { }
  const paid = rows.filter(a => a.mode === mode && a.status === 'succeeded').reduce((v, a) => v + a.amount_kes, 0);
  res.json({ bookingId: b.id, customerName: b.customer_name, bookingStatus: b.status, total: b.estimated_total, depositPercent: b.deposit_percent, preference: b.payment_preference || 'deposit', paid, balance: Math.max(0, b.estimated_total - paid), mode, ready, enabled: !!b.payment_authorized_at && ['confirmed', 'in_progress', 'completed'].includes(b.status), attempts: rows.map(publicAttempt) });
});
/** Save the intent under a booking row lock before sending exactly one M-PESA prompt. */
router.post('/start', async (req, res) => {
  res.set('Cache-Control', 'no-store'); let c; try { c = mpesa.configuration(); } catch { return res.status(503).json({ message: 'M-PESA is not configured yet.' }); }
  const db = await pool.connect(); let b, intent, callback;
  try {
    await db.query('BEGIN'); b = await authorized(db, req.body?.token, true);
    if (!b || !b.payment_authorized_at || !['confirmed', 'in_progress', 'completed'].includes(b.status)) { await db.query('ROLLBACK'); return res.sendStatus(409); }
    const rows = await attempts(db, b.id);
    if (rows.some(a => active.includes(a.status) || a.mode !== c.mode)) { await db.query('ROLLBACK'); return res.status(409).json({ message: 'An existing payment needs reconciliation, or this booking belongs to another payment mode.' }); }
    if (rows.some(a => Date.now() - new Date(a.created_at).getTime() < 60000) || rows.filter(a => Date.now() - new Date(a.created_at).getTime() < 3600000).length >= 5) { await db.query('ROLLBACK'); return res.status(429).json({ message: 'Wait before requesting another prompt.' }); }
    const paid = rows.filter(a => a.status === 'succeeded').reduce((v, a) => v + a.amount_kes, 0);
    const due = amountDue(b.estimated_total, b.deposit_percent, b.payment_preference || 'deposit', paid, req.body?.choice);
    if (!due) { await db.query('ROLLBACK'); return res.status(409).json({ message: 'No matching amount is due.' }); }
    const id = crypto.randomUUID(), key = token(); callback = c.publicBase + '/api/payments/callback/' + key;
    await db.query(`INSERT INTO payment_attempts(id,booking_id,amount_kes,purpose,mode,shortcode,status,callback_hash) VALUES($1,$2,$3,$4,$5,$6,'initiating',$7)`, [id, b.id, due.amount, due.purpose, c.mode, c.shortcode, hash(key)]);
    intent = { id, ...due }; await db.query('COMMIT');
  } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
  try {
    const { ok, body: r } = await mpesa.initiate(c, { amount: intent.amount, phone: b.phone, reference: 'B' + String(b.id).slice(-11), callback });
    if (ok && String(r.ResponseCode) === '0' && typeof r.CheckoutRequestID === 'string' && typeof r.MerchantRequestID === 'string') {
      await pool.query(`UPDATE payment_attempts SET checkout_id=$2,merchant_request_id=$3,status='pending' WHERE id=$1 AND status='initiating'`, [intent.id, r.CheckoutRequestID, r.MerchantRequestID]);
      return res.json({ message: 'Check your phone and approve the M-PESA prompt. Payment is not yet verified.' });
    }
    // An explicit rejection without a checkout can be retried; an ambiguous reply cannot.
    if (ok && r.ResponseCode !== undefined && String(r.ResponseCode) !== '0' && !r.CheckoutRequestID) {
      await pool.query("UPDATE payment_attempts SET status='failed' WHERE id=$1", [intent.id]); return res.status(409).json({ message: 'M-PESA rejected the request. Please try again later.' });
    }
    throw Error('Uncertain initialization');
  } catch (error) { if (error.notSent) { await pool.query("UPDATE payment_attempts SET status='failed' WHERE id=$1 AND status='initiating'", [intent.id]); return res.status(503).json({ message: 'M-PESA authentication failed before a prompt was sent. Contact staff.' }); } await pool.query("UPDATE payment_attempts SET status='uncertain' WHERE id=$1 AND status='initiating'", [intent.id]); return res.status(202).json({ message: 'Payment request outcome is uncertain. Do not pay again; ask staff to reconcile it.' }); }
});
/** Callback is only a hint to query the provider; unverified payloads never change money totals. */
router.post('/callback/:key', async (req, res) => {
  const k = req.params.key; if (!/^[a-f0-9]{64}$/.test(k)) return res.sendStatus(404);
  const { rows: [a] } = await pool.query('SELECT id,checkout_id FROM payment_attempts WHERE callback_hash=$1', [hash(k)]);
  if (!a) return res.sendStatus(404);
  res.json({ ResultCode: 0, ResultDesc: 'Received' });
  if (a.checkout_id && req.body?.Body?.stkCallback?.CheckoutRequestID === a.checkout_id) void reconcile(a.id).catch(() => { });
});
/** Verified collection totals (gross, not settlement/net or refunds) and a bounded reconciliation ledger. */
async function staffLedger() {
  const { rows: [summary] } = await pool.query(`SELECT COALESCE(sum(amount_kes) FILTER (WHERE status='succeeded' AND mode='live'),0) AS live_collected,
    COALESCE(sum(amount_kes) FILTER (WHERE status='succeeded' AND mode='sandbox'),0) AS sandbox_collected,
    count(*) FILTER(WHERE status IN ('initiating','pending','uncertain')) AS processing FROM payment_attempts`);
  const { rows } = await pool.query(`SELECT p.id,p.booking_id,p.amount_kes,p.purpose,p.mode,p.status,p.created_at,p.verified_at,b.customer_name FROM payment_attempts p JOIN booking_requests b ON b.id=p.booking_id ORDER BY p.created_at DESC LIMIT 100`);
  const { rows: daily } = await pool.query(`SELECT to_char(verified_at AT TIME ZONE 'Africa/Nairobi','YYYY-MM-DD') AS day,sum(amount_kes) AS amount FROM payment_attempts WHERE mode='live' AND status='succeeded' AND verified_at>=now()-interval '30 days' GROUP BY 1 ORDER BY 1`);
  const { rows: [outstanding] } = await pool.query(`SELECT COALESCE(sum(GREATEST(b.estimated_total-COALESCE(p.total,0),0)),0) AS amount FROM booking_requests b LEFT JOIN (SELECT booking_id,sum(amount_kes) AS total FROM payment_attempts WHERE mode='live' AND status='succeeded' GROUP BY booking_id) p ON p.booking_id=b.id WHERE b.payment_authorized_at IS NOT NULL AND b.status IN ('confirmed','in_progress','completed') AND NOT EXISTS (SELECT 1 FROM payment_attempts s WHERE s.booking_id=b.id AND s.mode='sandbox')`);
  return { summary, rows, daily, outstanding: outstanding.amount };
}
module.exports = { router, issueLink, reconcile, staffLedger, amountDue };
