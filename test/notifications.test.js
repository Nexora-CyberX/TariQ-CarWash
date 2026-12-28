/**
 * @file Direct manual notification route tests with a stubbed PostgreSQL pool.
 * Actual SQL execution and authentication are exercised separately by test:db.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

// Keep this test process isolated from a real database or any external service.
const poolPath = require.resolve('../src/config/database');
let query;
require.cache[poolPath] = { id: poolPath, filename: poolPath, loaded: true, exports: { query: (...args) => query(...args) } };
const router = require('../src/admin');

/**
 * Invoke a registered route with a test response object, bypassing only the session middleware.
 * @param {string} path - Express route pattern.
 * @param {string} method - HTTP method in lowercase.
 * @param {Object} req - Request fields including a simulated authenticated staff username.
 * @returns {Promise<Object>} Captured status and JSON response.
 */
async function invoke(path, method, req) {
  const layer = router.stack.find(l => l.route?.path === path && l.route.methods[method]);
  assert.ok(layer, 'Expected route ' + path);
  const result = { code: 200, body: undefined };
  const res = {
    status(code) { result.code = code; return this; },
    sendStatus(code) { result.code = code; return this; },
    json(body) { result.body = body; return this; }
  };
  await layer.route.stack[0].handle(req, res);
  return result;
}

/** Completing a booking returns a contact-queue state without contacting a provider. */
test('completion only changes the booking and returns its manual contact state', async () => {
  let calls = 0;
  query = async (sql, values) => {
    calls++;
    assert.match(sql, /UPDATE booking_requests SET status=/);
    assert.doesNotMatch(sql, /sending|notification_error=NULL/);
    assert.deepEqual(values, ['completed', '42', 'in_progress', null, null, null]);
    return { rowCount: 1, rows: [{ id: '42', notification_status: 'awaiting_contact' }] };
  };
  const result = await invoke('/bookings/:id/status', 'patch', { params: { id: '42' }, body: { previous: 'in_progress', status: 'completed' } });
  assert.deepEqual(result, { code: 200, body: { notification: 'awaiting_contact' } });
  assert.equal(calls, 1);
  assert.ok(!router.stack.some(l => l.route?.path === '/bookings/:id/notify-completed'));
});

/** Staff confirmation uses the authenticated identity and protects against consent bypass or duplicate writes. */
test('mark notified validates method, records the original staff identity, and is idempotent', async () => {
  const req = { params: { id: '42' }, body: { method: 'whatsapp', username: 'spoofed' }, staffUsername: 'staff-one' };
  const record = { completion_notified_at: '2026-12-28T12:00:00Z', completion_notified_by: 'staff-one', completion_notification_method: 'whatsapp' };
  query = async (sql, params) => {
    assert.match(sql, /completion_notified_at IS NULL/);
    assert.match(sql, /status='completed'/);
    assert.match(sql, /\$3<>'whatsapp' OR whatsapp_updates_opt_in/);
    assert.deepEqual(params, ['42', 'staff-one', 'whatsapp']);
    return { rowCount: 1, rows: [record] };
  };
  assert.deepEqual((await invoke('/bookings/:id/mark-notified', 'post', req)).body, { notification: 'notified', ...record });
  query = async sql => sql.startsWith('UPDATE') ? { rowCount: 0, rows: [] } : { rows: [{ status: 'completed', ...record }] };
  assert.deepEqual((await invoke('/bookings/:id/mark-notified', 'post', { ...req, staffUsername: 'other-staff' })).body, { notification: 'notified', ...record });
  assert.equal((await invoke('/bookings/:id/mark-notified', 'post', { ...req, body: { method: 'call' } })).code, 409);
  assert.equal((await invoke('/bookings/:id/mark-notified', 'post', { ...req, body: { method: 'invalid' } })).code, 400);
  query = async sql => sql.startsWith('UPDATE') ? { rowCount: 0, rows: [] } : { rows: [{ status: 'completed', whatsapp_updates_opt_in: false, completion_notified_at: null }] };
  assert.equal((await invoke('/bookings/:id/mark-notified', 'post', req)).code, 409);
});

/** The queue exposes staff-confirmed history and separate legacy records, not automatic error/retry controls. */
test('notification history returns separate states and supports an awaiting-contact filter', async () => {
  let calls = 0;
  query = async (sql, params) => {
    calls++;
    assert.match(sql, /completion_notified_at IS NOT NULL THEN 'notified'/);
    assert.match(sql, /'accepted' THEN 'legacy_accepted'/);
    if (calls === 1) return { rows: [{ notification_status: 'notified', count: '2' }, { notification_status: 'awaiting_contact', count: '1' }] };
    assert.deepEqual(params, ['awaiting_contact', 0]);
    return { rows: [{ id: '42', notification_status: 'awaiting_contact' }] };
  };
  const result = await invoke('/notifications', 'get', { query: { status: 'attention', page: '0' } });
  assert.deepEqual(result.body.byStatus, { awaiting_contact: 1, notified: 2, legacy_accepted: 0 });
  assert.equal(result.body.notifications[0].id, '42');
  assert.equal((await invoke('/notifications', 'get', { query: { status: 'failed' } })).code, 400);
});
