/**
 * @file Opt-in isolated PostgreSQL integration tests with temporary tables and manual completion-contact recording.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

/**
 * Regression scenario: HTTP booking workflow in an isolated PostgreSQL session.
 * @param {import("node:test").TestContext} t - Test context for setup and cleanup.
 * @returns {Promise<void>}
 */
test('HTTP booking workflow in an isolated PostgreSQL session', {
  skip: process.env.npm_lifecycle_event !== 'test:db' && !process.env.RUN_DB_TESTS
}, async t => {
  // Reject unexpected external requests: the completion workflow must never contact a provider.
  const originalFetch = globalThis.fetch;
  let outboundRequests = 0;
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith('http://127.0.0.1:')) { outboundRequests++; throw Error('Unexpected outbound request'); }
    return originalFetch(url, options);
  };
  process.env.ADMIN_PASSWORD = randomUUID();
  const app = require('../server');
  const pool = require('../src/config/database');
  const client = await pool.connect();
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    server.close();
    client.release(true);
    await pool.end();
    globalThis.fetch = originalFetch;
  });
  await client.query('CREATE TEMP TABLE booking_requests (LIKE public.booking_requests INCLUDING ALL)');
  await client.query(`ALTER TABLE pg_temp.booking_requests
    ADD COLUMN IF NOT EXISTS whatsapp_updates_opt_in boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS whatsapp_completion_notification_status text NOT NULL DEFAULT 'not_sent',
    ADD COLUMN IF NOT EXISTS whatsapp_completion_notification_error text,
    ADD COLUMN IF NOT EXISTS whatsapp_completion_message_id text,
    ADD COLUMN IF NOT EXISTS whatsapp_completion_notified_at timestamptz,
    ADD COLUMN IF NOT EXISTS completion_notified_at timestamptz,
    ADD COLUMN IF NOT EXISTS completion_notified_by text,
    ADD COLUMN IF NOT EXISTS completion_notification_method text`);
  for (const table of ['staff', 'staff_sessions', 'rates', 'bays', 'business_profile', 'payment_attempts']) {
    await client.query('CREATE TEMP TABLE ' + table + ' (LIKE public.' + table + ' INCLUDING ALL)');
  }
  pool.query = client.query.bind(client);
  await client.query('INSERT INTO pg_temp.business_profile(id,profile) VALUES(1,$1::jsonb)', [JSON.stringify(require('../public/js/business-profile').defaults)]);
  await require('../src/rates').seed();
  await require('../src/accounts').add('tester', process.env.ADMIN_PASSWORD);
  const url = 'http://127.0.0.1:' + server.address().port + '/api';
  const catalog = await (await fetch(url + '/catalog')).json();
  assert.deepEqual([catalog.vehicles.length, catalog.services.length, catalog.packages.length], [4, 12, 6]);
  const key = randomUUID();
  const data = {
    name: 'Test Customer', phone: '0712345678', vehicleId: 'saloon',
    packageId: 'quick', serviceIds: ['engine'], date: '2099-01-05', total: 1,
    whatsappUpdatesOptIn: true, paymentPreference: 'deposit'
  };
  /**
   * Send a booking fixture using the shared idempotency key.
   * @param {Object|string} body - Request payload.
   * @returns {Promise<Response>}
   */
  const post = body => fetch(url + '/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(body)
  });
  assert.equal((await post({})).status, 400);
  const results = await Promise.all([post(data), post(data)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 201]);
  const [a, b] = await Promise.all(results.map(r => r.json()));
  assert.equal(a.bookingId, b.bookingId);
  assert.equal(a.booking.estimatedTotal, 950);
  assert.equal((await post({ ...data, name: 'Different' })).status, 409);
  assert.equal((await post({ ...data, whatsappUpdatesOptIn: false })).status, 409);
  // Changing deposit/full preference must never silently reuse the original booking.
  assert.equal((await post({ ...data, paymentPreference: 'full' })).status, 409);
  assert.deepEqual((await client.query('SELECT status FROM pg_temp.booking_requests')).rows, [{ status: 'pending' }]);
  const admin = url + '/admin';
  const headers = { 'Content-Type': 'application/json', 'X-Staff': '1' };
  /**
   * Send a staff login using fixture credentials.
   * @param {string} password - Staff password.
   * @returns {Promise<Response>}
   */
  const login = password => fetch(admin + '/login', { headers, method: 'POST', body: JSON.stringify({ username: 'tester', password }) });
  assert.equal((await fetch(admin + '/bookings')).status, 401);
  assert.equal((await fetch(admin + '/statistics')).status, 401);
  for (const route of ['/schedule?date=2099-01-05', '/analytics', '/customers', '/notifications', '/navigation-counts', '/overview']) {
    assert.equal((await fetch(admin + route)).status, 401);
  }
  assert.equal((await login('wrong')).status, 401);
  const auth = await login(process.env.ADMIN_PASSWORD);
  assert.equal(auth.status, 204);
  headers.Cookie = auth.headers.get('set-cookie').split(';')[0];
  /**
   * Read authenticated navigation counts.
   * @returns {Promise<Object>}
   */
  const navCounts = async () => {
    const response = await fetch(admin + '/navigation-counts', { headers });
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.deepEqual(await navCounts(), { pendingBookings: 1, whatsappAttention: 0 });
  const list = await (await fetch(admin + '/bookings?status=pending&q=test&date=2099-01-05', { headers })).json();
  assert.equal(list.bookings.length, 1);
  /**
   * Send an authenticated staff JSON request.
   * @param {string} path - Endpoint path.
   * @param {Object|string} body - Request payload.
   * @param {string} [method] - HTTP request method.
   * @returns {Promise<Response>}
   */
  const send = (path, body, method = 'POST') => fetch(admin + path, { headers, method, body: JSON.stringify(body) });
  assert.equal((await send('/bays', { id: 1 })).status, 204);
  assert.equal((await send('/rates', { item: 'engine', vehicle: 'saloon', previous: 500, amount: 600 }, 'PATCH')).status, 204);
  assert.equal((await (await post(data)).json()).booking.estimatedTotal, 950);
  const other = await (await fetch(url + '/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify(data)
  })).json();
  assert.equal(other.booking.estimatedTotal, 1050);
  /**
   * Update the fixture booking status using its previous state.
   * @param {string|number} previous - Previous state or value.
   * @param {string} status - Allowed booking or notification status.
   * @returns {Promise<Response>}
   */
  const patch = (previous, status) => fetch(admin + '/bookings/' + a.bookingId + '/status', {
    headers, method: 'PATCH', body: JSON.stringify({ previous, status, bay: 1, starts: '09:00', ends: '10:00' })
  });
  assert.equal((await patch('pending', 'unknown')).status, 400);
  assert.equal((await patch('pending', 'confirmed')).status, 200);
  const path = '/bookings/' + other.bookingId + '/status';
  const slot = { status: 'confirmed', previous: 'pending', bay: 1, starts: '09:30', ends: '10:30' };
  assert.equal((await send(path, slot, 'PATCH')).status, 423);
  assert.equal((await send(path, { ...slot, starts: '10:00' }, 'PATCH')).status, 200);
  assert.equal((await patch('pending', 'cancelled')).status, 409);
  assert.equal((await patch('confirmed', 'in_progress')).status, 200);
  // Old failed provider records move into the manual queue without being overwritten.
  await client.query("UPDATE pg_temp.booking_requests SET whatsapp_completion_notification_status='failed',whatsapp_completion_notification_error='legacy failure' WHERE id=$1", [a.bookingId]);
  const completed = await patch('in_progress', 'completed');
  assert.equal(completed.status, 200);
  assert.equal((await completed.json()).notification, 'awaiting_contact');
  assert.equal(outboundRequests, 0);
  const attention = await (await fetch(admin + '/notifications?status=attention', { headers })).json();
  assert.equal(attention.byStatus.awaiting_contact, 1);
  assert.ok(attention.notifications.some(n => n.id === a.bookingId && n.whatsapp_updates_opt_in));
  assert.deepEqual(await navCounts(), { pendingBookings: 0, whatsappAttention: 1 });
  assert.equal((await send('/bookings/' + a.bookingId + '/notify-completed', {})).status, 404);
  const markPath = '/bookings/' + a.bookingId + '/mark-notified';
  assert.equal((await send(markPath, { method: 'invalid' })).status, 400);
  assert.equal((await send('/bookings/' + other.bookingId + '/mark-notified', { method: 'call' })).status, 409);
  assert.equal((await fetch(admin + markPath, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Staff': '1' }, body: JSON.stringify({ method: 'whatsapp' }) })).status, 401);
  const confirmations = await Promise.all([send(markPath, { method: 'whatsapp' }), send(markPath, { method: 'whatsapp' })]);
  assert.ok(confirmations.every(r => r.status === 200));
  const [record, repeated] = await Promise.all(confirmations.map(r => r.json()));
  assert.equal(record.notification, 'notified');
  assert.equal(record.completion_notified_by, 'tester');
  assert.equal(record.completion_notification_method, 'whatsapp');
  assert.equal(record.completion_notified_at, repeated.completion_notified_at);
  assert.equal((await send(markPath, { method: 'call' })).status, 409);
  assert.equal((await (await patch('completed', 'completed')).json()).notification, 'notified');
  const stored = (await client.query('SELECT whatsapp_completion_notification_status,whatsapp_completion_notification_error FROM pg_temp.booking_requests WHERE id=$1', [a.bookingId])).rows[0];
  assert.equal(stored.whatsapp_completion_notification_status, 'failed');
  assert.equal(stored.whatsapp_completion_notification_error, 'legacy failure');
  const noConsentKey = randomUUID();
  const noConsentResponse = await fetch(url + '/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': noConsentKey },
    body: JSON.stringify({ ...data, whatsappUpdatesOptIn: false })
  });
  const noConsentBooking = await noConsentResponse.json();
  const noConsentCompletion = await fetch(admin + '/bookings/' + noConsentBooking.bookingId + '/status', {
    headers, method: 'PATCH',
    body: JSON.stringify({ previous: 'pending', status: 'completed', bay: 1, starts: '09:00', ends: '10:00' })
  });
  assert.equal((await noConsentCompletion.json()).notification, 'awaiting_contact');
  assert.equal((await send('/bookings/' + noConsentBooking.bookingId + '/mark-notified', { method: 'whatsapp' })).status, 409);
  assert.equal((await send('/bookings/' + noConsentBooking.bookingId + '/mark-notified', { method: 'call' })).status, 200);
  const statistics = await (await fetch(admin + '/statistics', { headers })).json();
  assert.equal(statistics.totalBookings, 3);
  assert.deepEqual(statistics.byStatus, {
    pending: 0, contacted: 0, confirmed: 1, in_progress: 0, completed: 2, cancelled: 0
  });
  /**
   * Fetch and parse an authenticated admin API response.
   * @param {string} route - API route.
   * @returns {Promise<Object>}
   */
  const getAdmin = async route => {
    const response = await fetch(admin + route, { headers });
    assert.equal(response.status, 200, route);
    return response.json();
  };
  const schedule = await getAdmin('/schedule?date=2099-01-05');
  assert.deepEqual(schedule.bays, [1]);
  assert.equal(schedule.appointments.length, 1);
  assert.equal(schedule.appointments[0].id, other.bookingId);
  assert.equal(schedule.appointments[0].starts, '10:00');
  assert.equal(schedule.unassigned, 0);
  const customers = await getAdmin('/customers?q=0712345678');
  assert.equal(customers.matchingCount, 1);
  assert.equal(customers.customers[0].bookings, 3);
  assert.equal(customers.customers[0].completed, 2);
  assert.equal(customers.customers[0].completed_value, 2000);
  const history = await getAdmin('/bookings?customerPhone=254712345678');
  assert.equal(history.bookings.length, 3);
  const exact = await getAdmin('/bookings?bookingId=' + a.bookingId);
  assert.equal(exact.bookings.length, 1);
  assert.equal(exact.bookings[0].id, a.bookingId);
  assert.equal((await getAdmin('/bookings?customerPhone=254712345679')).bookings.length, 0);
  const notifications = await getAdmin('/notifications');
  assert.equal(notifications.byStatus.notified, 2);
  assert.equal(notifications.byStatus.awaiting_contact, 0);
  assert.equal(notifications.notifications.length, 2, 'Completed customers without WhatsApp opt-in can be contacted by phone');
  assert.equal((await getAdmin('/notifications?status=notified')).notifications.length, 2);
  assert.deepEqual(await navCounts(), { pendingBookings: 0, whatsappAttention: 0 });
  await client.query("UPDATE pg_temp.booking_requests SET requested_date=(now() AT TIME ZONE 'Africa/Nairobi')::date WHERE id=$1", [a.bookingId]);
  const analytics = await getAdmin('/analytics?days=7');
  assert.equal(analytics.daily.length, 7);
  assert.deepEqual(analytics.previous, { completedCount: 0, completedValue: 0, openValue: 0 });
  const overview = await getAdmin('/overview');
  assert.equal(overview.username, 'tester');
  assert.equal(overview.daily.length, 7);
  assert.equal(overview.todayCompleted, 1);
  assert.equal(overview.todayValue, 950);
  assert.equal(overview.physicalBays, 1);
  assert.ok(overview.upcoming.some(b => b.id === other.bookingId));
  assert.equal((await getAdmin('/notifications?status=attention')).notifications.length, 0);
  assert.equal(analytics.daily.reduce((sum, d) => sum + d.completedValue, 0), 950);
  assert.equal(analytics.daily.reduce((sum, d) => sum + d.completedCount, 0), 1);
  assert.ok(analytics.popularItems.some(item => item.kind === 'package' && item.item === 'quick' && item.count === 1));
  for (const route of ['/schedule?date=2026-02-30', '/analytics?days=365', '/customers?page=-1', '/notifications?status=delivered', '/bookings?customerPhone=0712345678']) {
    assert.equal((await fetch(admin + route, { headers })).status, 400, route);
  }
  // A motorcycle shares the same bay, but must use only motorcycle services.
  const bikeData = { ...data, vehicleId: 'motorcycle', packageId: 'bike_full', serviceIds: [], whatsappUpdatesOptIn: false };
  /**
   * Submit a motorcycle fixture with a new request key.
   * @param {Object|string} body - Request payload.
   * @returns {Promise<Response>}
   */
  const bikePost = body => fetch(url + '/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify(body) });
  assert.equal((await bikePost({ ...bikeData, packageId: 'quick' })).status, 400);
  assert.equal((await bikePost({ ...bikeData, serviceIds: ['vacuum'] })).status, 400);
  const bikeResponse = await bikePost(bikeData);
  assert.equal(bikeResponse.status, 201);
  const bike = await bikeResponse.json();
  assert.equal(bike.booking.vehicle, 'Motorcycle / Sport Bike');
  assert.equal(bike.booking.estimatedTotal, 850);
  const bikeList = await getAdmin('/bookings?vehicle=motorcycle');
  assert.equal(bikeList.bookings.length, 1); assert.equal(bikeList.bookings[0].id, bike.bookingId);
  const bikeSlot = '/bookings/' + bike.bookingId + '/status';
  assert.equal((await send(bikeSlot, { ...slot, starts: '10:15', ends: '11:15' }, 'PATCH')).status, 423);
  assert.equal((await send(bikeSlot, { ...slot, starts: '10:30', ends: '11:30' }, 'PATCH')).status, 200);
  assert.ok((await getAdmin('/schedule?date=2099-01-05')).appointments.some(b => b.vehicle_id === 'motorcycle'));
  assert.ok((await getAdmin('/settings')).rates.some(r => r.item === 'bike_body' && r.vehicle === 'motorcycle' && r.amount === 250));
  assert.equal((await send('/rates', { item: 'bike_body', vehicle: 'motorcycle', previous: 250, amount: 300 }, 'PATCH')).status, 204);
  await require('../src/rates').seed();
  assert.equal((await getAdmin('/settings')).rates.find(r => r.item === 'bike_body' && r.vehicle === 'motorcycle').amount, 300);
  assert.equal((await (await bikePost({ ...bikeData, packageId: null, serviceIds: ['bike_body'] })).json()).booking.estimatedTotal, 300);
  assert.equal((await send(bikeSlot, { status: 'completed', previous: 'confirmed' }, 'PATCH')).status, 200);
  await client.query("UPDATE pg_temp.booking_requests SET requested_date=(now() AT TIME ZONE 'Africa/Nairobi')::date WHERE id=$1", [bike.bookingId]);
  const bikeAnalytics = await getAdmin('/analytics?days=7');
  assert.deepEqual(bikeAnalytics.byVehicle.find(v => v.vehicleId === 'motorcycle'), { vehicleId: 'motorcycle', completedCount: 1, completedValue: 850, openValue: 0 });
  assert.ok(bikeAnalytics.popularItems.some(i => i.item === 'bike_full'));
  assert.equal((await getAdmin('/notifications?status=attention')).notifications[0].id, bike.bookingId);
  // Simulate an older accepted API record: it remains distinct from staff-confirmed contact.
  await client.query("UPDATE pg_temp.booking_requests SET whatsapp_completion_notification_status='accepted',whatsapp_completion_notified_at=now() WHERE id=$1", [bike.bookingId]);
  const legacy = await getAdmin('/notifications?status=legacy_accepted');
  assert.equal(legacy.notifications[0].id, bike.bookingId);
  assert.equal(legacy.notifications[0].completion_notified_at, null);
  assert.equal((await getAdmin('/notifications?status=attention')).notifications.length, 0);
  assert.equal(outboundRequests, 0, 'No automatic provider request is made');
  assert.equal((await fetch(admin + '/logout', { headers, method: 'POST', body: '{}' })).status, 204);
  assert.equal((await fetch(admin + '/bookings', { headers })).status, 401);
  await assert.rejects(client.query("UPDATE pg_temp.booking_requests SET status='invalid'"), { code: '23514' });
});
