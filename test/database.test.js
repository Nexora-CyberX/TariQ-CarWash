const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

test('HTTP booking workflow in an isolated PostgreSQL session', {
  skip: process.env.npm_lifecycle_event !== 'test:db' && !process.env.RUN_DB_TESTS
}, async t => {
  const apiEnvNames = ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID',
    'WHATSAPP_GRAPH_API_VERSION', 'WHATSAPP_COMPLETION_TEMPLATE', 'WHATSAPP_COMPLETION_LANGUAGE'];
  const previousApiEnv = Object.fromEntries(apiEnvNames.map(name => [name, process.env[name]]));
  const originalFetch = globalThis.fetch;
  for (const [name, value] of Object.entries({
    WHATSAPP_ACCESS_TOKEN: 'test-token',
    WHATSAPP_PHONE_NUMBER_ID: '123456789',
    WHATSAPP_GRAPH_API_VERSION: 'v23.0',
    WHATSAPP_COMPLETION_TEMPLATE: 'tariq_booking_completed',
    WHATSAPP_COMPLETION_LANGUAGE: 'en'
  })) process.env[name] = value;
  const sentMessages = [];
  let rejectNextWhatsAppMessage = true;
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith('https://graph.facebook.com/')) {
      sentMessages.push({ url, options });
      if (rejectNextWhatsAppMessage) {
        rejectNextWhatsAppMessage = false;
        return { ok: false, status: 503 };
      }
      return { ok: true, json: async () => ({ messages: [{ id: 'wamid.test' }] }) };
    }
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
    for (const [name, value] of Object.entries(previousApiEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  await client.query('CREATE TEMP TABLE booking_requests (LIKE public.booking_requests INCLUDING ALL)');
  await client.query(`ALTER TABLE pg_temp.booking_requests
    ADD COLUMN IF NOT EXISTS whatsapp_updates_opt_in boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS whatsapp_completion_notification_status text NOT NULL DEFAULT 'not_sent',
    ADD COLUMN IF NOT EXISTS whatsapp_completion_notification_error text,
    ADD COLUMN IF NOT EXISTS whatsapp_completion_message_id text,
    ADD COLUMN IF NOT EXISTS whatsapp_completion_notified_at timestamptz`);
  for (const table of ['staff', 'staff_sessions', 'rates', 'bays']) {
    await client.query('CREATE TEMP TABLE ' + table + ' (LIKE public.' + table + ' INCLUDING ALL)');
  }
  pool.query = client.query.bind(client);
  await require('../src/rates').seed();
  await require('../src/accounts').add('tester', process.env.ADMIN_PASSWORD);
  const url = 'http://127.0.0.1:' + server.address().port + '/api';
  const catalog = await (await fetch(url + '/catalog')).json();
  assert.deepEqual([catalog.vehicles.length, catalog.services.length, catalog.packages.length], [4, 12, 6]);
  const key = randomUUID();
  const data = {
    name: 'Test Customer', phone: '0712345678', vehicleId: 'saloon',
    packageId: 'quick', serviceIds: ['engine'], date: '2099-01-05', total: 1,
    whatsappUpdatesOptIn: true
  };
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
  assert.deepEqual((await client.query('SELECT status FROM pg_temp.booking_requests')).rows, [{ status: 'pending' }]);
  const admin = url + '/admin';
  const headers = { 'Content-Type': 'application/json', 'X-Staff': '1' };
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
  const navCounts = async () => {
    const response = await fetch(admin + '/navigation-counts', { headers });
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.deepEqual(await navCounts(), { pendingBookings: 1, whatsappAttention: 0 });
  const list = await (await fetch(admin + '/bookings?status=pending&q=test&date=2099-01-05', { headers })).json();
  assert.equal(list.bookings.length, 1);
  const send = (path, body, method = 'POST') => fetch(admin + path, { headers, method, body: JSON.stringify(body) });
  assert.equal((await send('/bays', { id: 1 })).status, 204);
  assert.equal((await send('/rates', { item: 'engine', vehicle: 'saloon', previous: 500, amount: 600 }, 'PATCH')).status, 204);
  assert.equal((await (await post(data)).json()).booking.estimatedTotal, 950);
  const other = await (await fetch(url + '/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify(data)
  })).json();
  assert.equal(other.booking.estimatedTotal, 1050);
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
  const completed = await patch('in_progress', 'completed');
  assert.equal(completed.status, 200);
  const completionResult = await completed.json();
  assert.equal(completionResult.notification, 'failed');
  assert.match(completionResult.notificationError, /HTTP 503/);
  assert.equal(sentMessages.length, 1);
  const failures = await (await fetch(admin + '/notifications?status=failed', { headers })).json();
  assert.equal(failures.byStatus.failed, 1);
  assert.equal(failures.notifications[0].id, a.bookingId);
  assert.equal(failures.notifications[0].retryable, true);
  const attention = await (await fetch(admin + '/notifications?status=attention', { headers })).json();
  assert.ok(attention.notifications.some(n => n.id === a.bookingId));
  assert.deepEqual(await navCounts(), { pendingBookings: 0, whatsappAttention: 1 });
  const retried = await send('/bookings/' + a.bookingId + '/notify-completed', {});
  assert.equal(retried.status, 200);
  assert.equal((await retried.json()).notification, 'accepted');
  assert.equal(sentMessages.length, 2);
  const repeatedCompletion = await patch('completed', 'completed');
  assert.equal((await repeatedCompletion.json()).notification, 'accepted');
  assert.equal(sentMessages.length, 2);
  assert.deepEqual((await client.query(`SELECT whatsapp_updates_opt_in,
    whatsapp_completion_notification_status,whatsapp_completion_message_id
    FROM pg_temp.booking_requests WHERE id=$1`, [a.bookingId])).rows, [{
    whatsapp_updates_opt_in: true,
    whatsapp_completion_notification_status: 'accepted',
    whatsapp_completion_message_id: 'wamid.test'
  }]);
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
  assert.equal((await noConsentCompletion.json()).notification, 'not_opted_in');
  assert.equal(sentMessages.length, 2);
  const statistics = await (await fetch(admin + '/statistics', { headers })).json();
  assert.equal(statistics.totalBookings, 3);
  assert.deepEqual(statistics.byStatus, {
    pending: 0, contacted: 0, confirmed: 1, in_progress: 0, completed: 2, cancelled: 0
  });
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
  assert.equal(notifications.byStatus.accepted, 1);
  assert.equal(notifications.byStatus.failed, 0);
  assert.equal(notifications.notifications.length, 1, 'Customers without opt-in are excluded');
  assert.equal(notifications.notifications[0].retryable, false);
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
  assert.equal(sentMessages.length, 2, 'Motorcycle without opt-in does not send a notification');
  assert.equal((await fetch(admin + '/logout', { headers, method: 'POST', body: '{}' })).status, 204);
  assert.equal((await fetch(admin + '/bookings', { headers })).status, 401);
  await assert.rejects(client.query("UPDATE pg_temp.booking_requests SET status='invalid'"), { code: '23514' });
});
