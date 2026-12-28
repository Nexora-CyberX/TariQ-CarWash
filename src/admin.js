const express = require('express');
const { randomBytes, createHash, generateKeySync } = require('node:crypto');
const pool = require('./config/database');
const router = express.Router();
const { authenticate } = require('./accounts');
const { sendCompletionNotification } = require('./whatsapp');
const attempts = new Map();
const lifetime = 8 * 60 * 60 * 1000;
const digest = value => createHash('sha256').update(value).digest();
const statuses = ['pending', 'contacted', 'confirmed', 'in_progress', 'completed', 'cancelled'];
const { normalizePhoneSearch } = require('./phone');
const { catalog } = require('./booking');

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && (req.get('X-Staff') !== '1' || !req.is('application/json'))) {
    return res.sendStatus(403);
  }
  for (const [ip, entry] of attempts) if (entry.until <= Date.now()) attempts.delete(ip);
  req.sessionKey = req.headers.cookie?.match(/(?:^|; *)tariqStaff=([a-f0-9]{64})(?:;|$)/)?.[1];
  next();
});

router.post('/login', async (req, res) => {
  const entry = attempts.get(req.ip) || { count: 0, until: Date.now() + 600000 };
  if (entry.count >= 6) return res.sendStatus(429);
  entry.count++;
  attempts.set(req.ip, entry);
  const { username, password } = req.body || {};
  if (!await authenticate(username, password)) {
    return res.sendStatus(401);
  }
  attempts.delete(req.ip);
  await pool.query('DELETE FROM staff_sessions WHERE expires_at<=now() OR token_hash=$1', [digest(req.sessionKey || '').toString('hex')]);
  const token = randomBytes(32).toString('hex');
  await pool.query("INSERT INTO staff_sessions VALUES($1,$2,now()+interval '8 hours')",
    [digest(token).toString('hex'), username]);
  res.cookie('tariqStaff', token, {
    httpOnly: true, secure: req.secure || process.env.NODE_ENV === 'production',
    sameSite: 'strict', path: '/api/admin', maxAge: lifetime
  });
  res.sendStatus(204);
});


router.use(async (req, res, next) => {
  if (!req.sessionKey) return res.sendStatus(401);
  req.tokenHash = digest(req.sessionKey).toString('hex');
  const result = await pool.query('SELECT username FROM staff_sessions WHERE token_hash=$1 AND expires_at>now()', [req.tokenHash]);
  if (!result.rowCount) return res.sendStatus(401);
  req.staffUsername = result.rows[0].username;
  next();
});
router.post('/logout', async (req, res) => {
  await pool.query('DELETE FROM staff_sessions WHERE token_hash=$1', [req.tokenHash]);
  res.clearCookie('tariqStaff', { path: '/api/admin' });
  res.sendStatus(204);
});
router.get('/settings', async (req, res) => {
  const rates = (await pool.query('SELECT * FROM rates ORDER BY item,vehicle')).rows;
  const bays = (await pool.query('SELECT id FROM bays ORDER BY id')).rows.map(r => r.id);
  res.json({ rates, bays });
});
router.get('/statistics', async (req, res) => {
  const result = await pool.query('SELECT status,COUNT(*) AS count FROM booking_requests GROUP BY status');
  const byStatus = Object.fromEntries(statuses.map(status => [status, 0]));
  for (const row of result.rows) byStatus[row.status] = Number(row.count);
  const totalBookings = Object.values(byStatus).reduce((total, count) => total + count, 0);
  res.json({ totalBookings, byStatus });
});
// Navigation badges are actual operational counts, not fabricated unread WhatsApp messages.
router.get('/navigation-counts', async (req, res) => {
  const { rows } = await pool.query(`SELECT
    COUNT(*) FILTER (WHERE status='pending') AS pending_bookings,
    COUNT(*) FILTER (WHERE status='completed' AND whatsapp_updates_opt_in AND (
      whatsapp_completion_notification_status IN ('pending','failed','not_sent') OR
      (whatsapp_completion_notification_status='sending' AND updated_at < now()-interval '1 minute')
    )) AS whatsapp_attention
    FROM booking_requests`);
  res.json({ pendingBookings: Number(rows[0].pending_bookings), whatsappAttention: Number(rows[0].whatsapp_attention) });
});
// Snapshot of today's requests and current reservations, using the business timezone.
router.get('/overview', async (req, res) => {
  const { rows: [summary] } = await pool.query(`WITH bounds AS (SELECT (now() AT TIME ZONE 'Africa/Nairobi')::date AS today)
    SELECT to_char(today,'YYYY-MM-DD') AS day,
      COUNT(b.id) FILTER (WHERE b.requested_date=today) AS today_bookings,
      COUNT(b.id) FILTER (WHERE b.requested_date=today AND b.status='completed') AS today_completed,
      COALESCE(SUM(b.estimated_total) FILTER (WHERE b.requested_date=today AND b.status='completed'),0) AS today_value,
      COUNT(b.id) FILTER (WHERE b.status='pending') AS pending_bookings,
      COUNT(DISTINCT b.bay) FILTER (WHERE b.requested_date=today AND b.status IN ('confirmed','in_progress')) AS reserved_bays,
      COALESCE(SUM(EXTRACT(EPOCH FROM (b.ends-b.starts))/60) FILTER (WHERE b.requested_date=today AND b.status IN ('confirmed','in_progress')),0) AS reserved_minutes,
      COUNT(b.id) FILTER (WHERE b.status='completed' AND b.whatsapp_updates_opt_in AND (
        b.whatsapp_completion_notification_status IN ('pending','failed','not_sent') OR
        (b.whatsapp_completion_notification_status='sending' AND b.updated_at < now()-interval '1 minute'))) AS whatsapp_attention,
      (SELECT COUNT(*) FROM bays) AS physical_bays
    FROM bounds LEFT JOIN booking_requests b ON true GROUP BY today`);
  const { rows: recent } = await pool.query(`SELECT to_char(d.day,'YYYY-MM-DD') AS day,
    COALESCE(SUM(b.estimated_total) FILTER (WHERE b.status='completed'),0) AS completed_value
    FROM generate_series(($1::date-6)::timestamp,$1::date::timestamp,interval '1 day') AS d(day)
    LEFT JOIN booking_requests b ON b.requested_date=d.day::date GROUP BY d.day ORDER BY d.day`, [summary.day]);
  const { rows: upcoming } = await pool.query(`SELECT id,customer_name,vehicle_id,package_id,service_ids,status,bay,
    to_char(requested_date,'YYYY-MM-DD') AS day,left(starts::text,5) AS starts,left(ends::text,5) AS ends
    FROM booking_requests WHERE status IN ('confirmed','in_progress')
    AND requested_date+ends > now() AT TIME ZONE 'Africa/Nairobi'
    ORDER BY requested_date,starts,id LIMIT 8`);
  res.json({
    username: req.staffUsername, day: summary.day, todayBookings: Number(summary.today_bookings),
    todayCompleted: Number(summary.today_completed), todayValue: Number(summary.today_value), pendingBookings: Number(summary.pending_bookings),
    reservedBays: Number(summary.reserved_bays), reservedMinutes: Number(summary.reserved_minutes), physicalBays: Number(summary.physical_bays),
    whatsappAttention: Number(summary.whatsapp_attention), daily: recent.map(r => ({ day: r.day, completedValue: Number(r.completed_value) })), upcoming
  });
});
// Read-only operational views share the same staff authentication as bookings.
const validPage = value => typeof value === 'string' && /^\d{1,6}$/.test(value);
const validDate = value => {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
router.get('/schedule', async (req, res) => {
  const { date } = req.query;
  if (!validDate(date)) return res.sendStatus(400);
  const bays = (await pool.query('SELECT id FROM bays ORDER BY id')).rows.map(r => r.id);
  const { rows } = await pool.query(`SELECT id,customer_name,vehicle_id,package_id,service_ids,status,bay,
    left(starts::text,5) AS starts,left(ends::text,5) AS ends
    FROM booking_requests WHERE requested_date=$1::date AND status IN ('confirmed','in_progress')
    ORDER BY bay,starts,id`, [date]);
  const unassigned = await pool.query(`SELECT COUNT(*) AS count FROM booking_requests
    WHERE requested_date=$1::date AND status IN ('pending','contacted')`, [date]);
  res.json({ date, bays, appointments: rows, unassigned: Number(unassigned.rows[0].count) });
});
router.get('/analytics', async (req, res) => {
  const { days = '30' } = req.query;
  if (!['7', '30', '90'].includes(days)) return res.sendStatus(400);
  const { rows } = await pool.query(`WITH bounds AS (
      SELECT (now() AT TIME ZONE 'Africa/Nairobi')::date AS last_day
    ), dates AS (
      SELECT generate_series((last_day-($1::integer-1))::timestamp,last_day::timestamp,interval '1 day')::date AS day FROM bounds
    ) SELECT to_char(d.day,'YYYY-MM-DD') AS day,
      COUNT(b.id) FILTER (WHERE b.status='completed') AS completed_count,
      COALESCE(SUM(b.estimated_total) FILTER (WHERE b.status='completed'),0) AS completed_value,
      COALESCE(SUM(b.estimated_total) FILTER (WHERE b.status IN ('pending','contacted','confirmed','in_progress')),0) AS open_value
    FROM dates d LEFT JOIN booking_requests b ON b.requested_date=d.day GROUP BY d.day ORDER BY d.day`, [Number(days)]);
  const items = (await pool.query(`WITH completed AS (
      SELECT package_id,service_ids FROM booking_requests WHERE status='completed'
        AND requested_date BETWEEN $1::date AND $2::date
    ), items AS (
      SELECT package_id AS item,'package' AS kind FROM completed WHERE package_id IS NOT NULL
      UNION ALL SELECT unnest(service_ids) AS item,'service' AS kind FROM completed
    ) SELECT item,kind,COUNT(*) AS count FROM items GROUP BY item,kind ORDER BY count DESC,item LIMIT 10`, [rows[0].day, rows[rows.length - 1].day])).rows;
  const { rows: [previous] } = await pool.query(`SELECT COUNT(*) FILTER (WHERE status='completed') AS completed_count,
    COALESCE(SUM(estimated_total) FILTER (WHERE status='completed'),0) AS completed_value,
    COALESCE(SUM(estimated_total) FILTER (WHERE status IN ('pending','contacted','confirmed','in_progress')),0) AS open_value
    FROM booking_requests WHERE requested_date >= $1::date-$2::integer AND requested_date < $1::date`, [rows[0].day, Number(days)]);
  const { rows: vehicleTotals } = await pool.query(`SELECT vehicle_id,COUNT(*) FILTER (WHERE status='completed') AS completed_count,
    COALESCE(SUM(estimated_total) FILTER (WHERE status='completed'),0) AS completed_value,
    COALESCE(SUM(estimated_total) FILTER (WHERE status IN ('pending','contacted','confirmed','in_progress')),0) AS open_value
    FROM booking_requests WHERE requested_date BETWEEN $1::date AND $2::date GROUP BY vehicle_id`, [rows[0].day, rows[rows.length - 1].day]);
  res.json({
    days: Number(days), daily: rows.map(r => ({
      day: r.day, completedCount: Number(r.completed_count),
      completedValue: Number(r.completed_value), openValue: Number(r.open_value)
    })),
    previous: { completedCount: Number(previous.completed_count), completedValue: Number(previous.completed_value), openValue: Number(previous.open_value) },
    popularItems: items.map(r => ({ ...r, count: Number(r.count) })), byVehicle: catalog.vehicles.map(v => {
      const r = vehicleTotals.find(x => x.vehicle_id === v.id); return { vehicleId: v.id, completedCount: Number(r?.completed_count || 0), completedValue: Number(r?.completed_value || 0), openValue: Number(r?.open_value || 0) };
    })
  });
});
router.get('/customers', async (req, res) => {
  const { q = '', page = '0' } = req.query;
  if (typeof q !== 'string' || q.length > 100 || !validPage(page)) return res.sendStatus(400);
  const search = q.trim(), phone = normalizePhoneSearch(search) || '';
  const { rows } = await pool.query(`WITH customers AS (
      SELECT phone,(array_agg(customer_name ORDER BY created_at DESC,id DESC))[1] AS customer_name,
        COUNT(*) AS bookings,COUNT(*) FILTER (WHERE status='completed') AS completed,
        COALESCE(SUM(estimated_total) FILTER (WHERE status='completed'),0) AS completed_value,
        to_char(MAX(requested_date),'YYYY-MM-DD') AS last_requested_date,MAX(created_at) AS last_booking
      FROM booking_requests GROUP BY phone
      HAVING $1='' OR bool_or(strpos(lower(customer_name),lower($1))>0)
        OR strpos(phone,$1)>0 OR ($2<>'' AND strpos(phone,$2)>0)
    ) SELECT *,COUNT(*) OVER() AS matching_count FROM customers
      ORDER BY last_booking DESC,phone LIMIT 26 OFFSET $3`, [search, phone, Number(page) * 25]);
  res.json({
    more: rows.length > 25, matchingCount: Number(rows[0]?.matching_count || 0),
    customers: rows.slice(0, 25).map(({ last_booking, matching_count, ...r }) => ({
      ...r, bookings: Number(r.bookings),
      completed: Number(r.completed), completed_value: Number(r.completed_value)
    }))
  });
});
router.get('/notifications', async (req, res) => {
  const { status = '', page = '0' } = req.query;
  const states = ['not_sent', 'pending', 'sending', 'accepted', 'failed'];
  if (typeof status !== 'string' || (status && status !== 'attention' && !states.includes(status)) || !validPage(page)) return res.sendStatus(400);
  const counts = (await pool.query(`SELECT whatsapp_completion_notification_status AS status,COUNT(*) AS count
    FROM booking_requests WHERE status='completed' AND whatsapp_updates_opt_in GROUP BY 1`)).rows;
  const byStatus = Object.fromEntries(states.map(s => [s, 0]));
  for (const r of counts) byStatus[r.status] = Number(r.count);
  const { rows } = await pool.query(`SELECT id,customer_name,phone,vehicle_id,to_char(requested_date,'YYYY-MM-DD') AS day,
    whatsapp_completion_notification_status AS notification_status,whatsapp_completion_notification_error AS error,
    whatsapp_completion_notified_at AS notified_at,
    (whatsapp_completion_notification_status IN ('failed','pending') OR
      (whatsapp_completion_notification_status='sending' AND updated_at < now()-interval '1 minute')) AS retryable
    FROM booking_requests WHERE status='completed' AND whatsapp_updates_opt_in
      AND ($1='' OR whatsapp_completion_notification_status=$1 OR ($1='attention' AND (
        whatsapp_completion_notification_status IN ('pending','failed','not_sent') OR
        (whatsapp_completion_notification_status='sending' AND updated_at < now()-interval '1 minute'))))
    ORDER BY CASE whatsapp_completion_notification_status WHEN 'failed' THEN 0 WHEN 'pending' THEN 1 WHEN 'not_sent' THEN 2 WHEN 'sending' THEN 3 ELSE 4 END,id DESC LIMIT 26 OFFSET $2`, [status, Number(page) * 25]);
  res.json({ byStatus, more: rows.length > 25, notifications: rows.slice(0, 25) });
});
router.patch('/rates', async (req, res) => {
  const { item, vehicle, amount, previous } = req.body || {};
  if (typeof item !== 'string' || typeof vehicle !== 'string' || !Number.isInteger(previous) ||
    !Number.isInteger(amount) || amount < 1 || amount > (vehicle === 'discount' ? 99 : 10000000)) return res.sendStatus(400);
  const result = await pool.query('UPDATE rates SET amount=$1 WHERE item=$2 AND vehicle=$3 AND amount=$4',
    [amount, item, vehicle, previous]);
  res.sendStatus(result.rowCount ? 204 : 409);
});
router.post('/bays', async (req, res) => {
  const id = req.body?.id;
  if (!Number.isInteger(id) || id < 1 || id > 1000) return res.sendStatus(400);
  const result = await pool.query('INSERT INTO bays VALUES($1) ON CONFLICT DO NOTHING', [id]);
  res.sendStatus(result.rowCount ? 204 : 409);
});
router.get('/bookings', async (req, res) => {
  const { q = '', status = '', date = '', page = '0', customerPhone = '', bookingId = '', vehicle = '' } = req.query;
  if (![q, status, date, page, customerPhone, bookingId, vehicle].every(v => typeof v === 'string') || q.length > 100 ||
    (vehicle && !catalog.vehicles.some(v => v.id === vehicle)) ||
    (status && !statuses.includes(status)) || !validPage(page) ||
    (customerPhone && !/^254[17]\d{8}$/.test(customerPhone)) ||
    (bookingId && !/^\d{1,18}$/.test(bookingId))) return res.sendStatus(400);
  const searchText = q.trim();
  const phoneSearch = normalizePhoneSearch(searchText);
  const phoneDigits = /^[+\d\s().-]+$/.test(searchText)
    ? searchText.replace(/\D/g, '')
    : '';
  const phoneVariants = phoneSearch ? [phoneSearch] : phoneDigits ? [phoneDigits] : [];
  const phonePrefix = phoneVariants[0] || '';
  const result = await pool.query(`
    SELECT id,customer_name,phone,vehicle_id,package_id,service_ids,estimated_total,
      to_char(requested_date,'YYYY-MM-DD') AS day, preferred_time,notes,status,bay,starts,ends,
      whatsapp_updates_opt_in,whatsapp_completion_notification_status,
      whatsapp_completion_notification_error,
      (whatsapp_completion_notification_status IN ('pending','failed') OR
        (whatsapp_completion_notification_status='sending'
          AND updated_at < NOW()-interval '1 minute')) AS whatsapp_completion_notification_retryable
    FROM booking_requests WHERE
      ($1='' OR strpos(lower(customer_name),lower($1))>0 OR
       strpos(phone,$1)>0 OR ($4<>'' AND strpos(phone,$4)>0) OR
       ($5<>'' AND strpos(phone,$5)>0) OR id::text=$1)
      AND ($2='' OR status=$2) AND ($3='' OR requested_date::text=$3)
      AND ($7='' OR phone=$7) AND ($8='' OR id::text=$8) AND ($9='' OR vehicle_id=$9)
    ORDER BY id DESC LIMIT 26 OFFSET $6`, [searchText, status, date, phonePrefix, phoneDigits, Number(page) * 25, customerPhone, bookingId, vehicle]);
  const bays = (await pool.query('SELECT id FROM bays ORDER BY id')).rows.map(r => r.id);
  res.json({ statuses, bays, more: result.rows.length > 25, bookings: result.rows.slice(0, 25) });
});


async function deliverCompletionNotification(id) {
  const claim = await pool.query(`
    UPDATE booking_requests SET whatsapp_completion_notification_status='sending',updated_at=NOW(),
      whatsapp_completion_notification_error=NULL
    WHERE id=$1 AND status='completed' AND whatsapp_updates_opt_in
      AND whatsapp_completion_notification_status='pending'
    RETURNING customer_name,phone`, [id]);

  if (!claim.rowCount) {
    const result = await pool.query(`SELECT whatsapp_updates_opt_in,
        whatsapp_completion_notification_status,whatsapp_completion_notification_error
      FROM booking_requests WHERE id=$1`, [id]);
    const booking = result.rows[0];
    if (!booking) return { status: 'not_found' };
    if (!booking.whatsapp_updates_opt_in) return { status: 'not_opted_in' };
    return {
      status: booking.whatsapp_completion_notification_status,
      error: booking.whatsapp_completion_notification_error
    };
  }

  try {
    const messageId = await sendCompletionNotification({
      bookingId: id,
      customerName: claim.rows[0].customer_name,
      phone: claim.rows[0].phone
    });
    await pool.query(`UPDATE booking_requests SET
        whatsapp_completion_notification_status='accepted',
        whatsapp_completion_message_id=$2,whatsapp_completion_notified_at=NOW(),
        whatsapp_completion_notification_error=NULL,updated_at=NOW()
      WHERE id=$1 AND whatsapp_completion_notification_status='sending'`, [id, messageId]);
    return { status: 'accepted' };
  } catch (error) {
    console.error('WhatsApp completion notification failed for booking #' + id + ':', error.message);
    await pool.query(`UPDATE booking_requests SET
        whatsapp_completion_notification_status='failed',
        whatsapp_completion_notification_error=$2,updated_at=NOW()
      WHERE id=$1 AND whatsapp_completion_notification_status='sending'`, [id, error.message]);
    return { status: 'failed', error: error.message };
  }
}

router.patch('/bookings/:id/status', async (req, res) => {
  const { status, previous } = req.body || {};
  if (!/^\d{1,18}$/.test(req.params.id) || !statuses.includes(status) ||
    !statuses.includes(previous)) return res.sendStatus(400);
  const active = ['confirmed', 'in_progress'].includes(status);
  const { bay, starts, ends } = req.body;
  const validTime = t => typeof t === 'string' && /^(0[7-9]|1[0-6]):[0-5]\d$|^17:00$/.test(t);
  if (active && (!Number.isInteger(bay) || bay < 1 || bay > 1000 ||
    !validTime(starts) || !validTime(ends) || starts >= ends)) return res.sendStatus(422);
  try {
    const result = await pool.query(`UPDATE booking_requests SET status=$1, updated_at=NOW(),
      bay=$4, starts=$5, ends=$6,
      whatsapp_completion_notification_status=CASE
        WHEN $1='completed' AND whatsapp_updates_opt_in
          AND whatsapp_completion_notification_status IN ('not_sent','failed')
        THEN 'pending' ELSE whatsapp_completion_notification_status END,
      whatsapp_completion_notification_error=CASE
        WHEN $1='completed' AND whatsapp_updates_opt_in
          AND whatsapp_completion_notification_status IN ('not_sent','failed')
        THEN NULL ELSE whatsapp_completion_notification_error END
      WHERE id=$2 AND status=$3
      AND ($1 NOT IN ('confirmed','in_progress') OR
        (requested_date+$6::time > now() AT TIME ZONE 'Africa/Nairobi'
         AND ($1 <> 'confirmed' OR requested_date+$5::time >= date_trunc('minute',now() AT TIME ZONE 'Africa/Nairobi'))))
      RETURNING id`, [status, req.params.id, previous, active ? bay : null, active ? starts : null, active ? ends : null]);
    if (!result.rowCount) return res.sendStatus(409);
    const notification = status === 'completed'
      ? await deliverCompletionNotification(result.rows[0].id)
      : { status: 'not_applicable' };
    res.json({ notification: notification.status, notificationError: notification.error });
  } catch (error) {
    if (error.code === '23P01') return res.sendStatus(423);
    if (error.code === '23503') return res.sendStatus(422);
    throw error;
  }
});

router.post('/bookings/:id/notify-completed', async (req, res) => {
  if (!/^\d{1,18}$/.test(req.params.id)) return res.sendStatus(400);
  const result = await pool.query(`UPDATE booking_requests SET
      whatsapp_completion_notification_status='pending',
      whatsapp_completion_notification_error=NULL,updated_at=NOW()
    WHERE id=$1 AND status='completed' AND whatsapp_updates_opt_in
      AND (whatsapp_completion_notification_status IN ('failed','pending') OR
        (whatsapp_completion_notification_status='sending'
          AND updated_at < NOW()-interval '1 minute'))
    RETURNING id`, [req.params.id]);
  if (!result.rowCount) {
    const current = await pool.query(`SELECT status,whatsapp_updates_opt_in,
        whatsapp_completion_notification_status,whatsapp_completion_notification_error
      FROM booking_requests WHERE id=$1`, [req.params.id]);
    const booking = current.rows[0];
    if (!booking) return res.sendStatus(404);
    if (!booking.whatsapp_updates_opt_in) {
      return res.status(409).json({ notification: 'not_opted_in' });
    }
    return res.json({
      notification: booking.whatsapp_completion_notification_status,
      notificationError: booking.whatsapp_completion_notification_error
    });
  }
  const notification = await deliverCompletionNotification(result.rows[0].id);
  res.json({ notification: notification.status, notificationError: notification.error });
});
module.exports = router;
