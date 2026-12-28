/**
 * @file Staff-only operations API: sessions, bookings, scheduling, customer history, estimates, rates and completion notifications.
 */
const express = require('express');
const { randomBytes, createHash, generateKeySync } = require('node:crypto');
const pool = require('./config/database');
const router = express.Router();
const { authenticate } = require('./accounts');
// In-memory login throttling and eight-hour session lifetime.
const attempts = new Map();
const lifetime = 8 * 60 * 60 * 1000;
/**
 * Hash a session token before database lookup or storage.
 * @param {string|number} value - Input or display value.
 * @returns {Buffer}
 */
const digest = value => createHash('sha256').update(value).digest();
// Stable operational statuses shared with database constraints.
const statuses = ['pending', 'contacted', 'confirmed', 'in_progress', 'completed', 'cancelled'];
// Retired API failures are now awaiting manual contact; an old acceptance is not proof of delivery.
const notificationState = `CASE WHEN completion_notified_at IS NOT NULL THEN 'notified'
  WHEN whatsapp_completion_notification_status='accepted' THEN 'legacy_accepted' ELSE 'awaiting_contact' END`;

const { normalizePhoneSearch } = require('./phone');
const { catalog } = require('./booking');

/**
 * Set no-store headers, enforce staff write request requirements and read the session cookie.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @param {import("express").NextFunction} next - Continue middleware execution.
 * @returns {void}
 */
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && (req.get('X-Staff') !== '1' || !req.is('application/json'))) {
    return res.sendStatus(403);
  }
  for (const [ip, entry] of attempts) if (entry.until <= Date.now()) attempts.delete(ip);
  req.sessionKey = req.headers.cookie?.match(/(?:^|; *)tariqStaff=([a-f0-9]{64})(?:;|$)/)?.[1];
  next();
});

/**
 * Rate-limit staff authentication and establish a hashed eight-hour session cookie.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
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


/**
 * Require an unexpired hashed staff session and attach the authenticated username.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @param {import("express").NextFunction} next - Continue middleware execution.
 * @returns {Promise<void>}
 */
router.use(async (req, res, next) => {
  if (!req.sessionKey) return res.sendStatus(401);
  req.tokenHash = digest(req.sessionKey).toString('hex');
  const result = await pool.query('SELECT username FROM staff_sessions WHERE token_hash=$1 AND expires_at>now()', [req.tokenHash]);
  if (!result.rowCount) return res.sendStatus(401);
  req.staffUsername = result.rows[0].username;
  next();
});
/**
 * Revoke the current session and clear its cookie.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
router.post('/logout', async (req, res) => {
  await pool.query('DELETE FROM staff_sessions WHERE token_hash=$1', [req.tokenHash]);
  res.clearCookie('tariqStaff', { path: '/api/admin' });
  res.sendStatus(204);
});
/**
 * Return database rate rows and configured bay IDs.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
router.get('/settings', async (req, res) => {
  const rates = (await pool.query('SELECT * FROM rates ORDER BY item,vehicle')).rows;
  const bays = (await pool.query('SELECT id FROM bays ORDER BY id')).rows.map(r => r.id);
  res.json({ rates, bays, business: await require('./business').getProfile() });
});
/** Save an authenticated staff business profile update with validation and revision protection. */
router.patch('/business', async (req, res) => {
  try { res.json(await require('./business').updateProfile(req.body?.profile, req.body?.revision)); }
  catch (e) { if (e.status === 409 || !e.code) return res.status(e.status || 400).json({ message: e.message }); throw e; }
});
/**
 * Return all-time booking counts by status, including empty statuses.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
router.get('/statistics', async (req, res) => {
  const result = await pool.query('SELECT status,COUNT(*) AS count FROM booking_requests GROUP BY status');
  const byStatus = Object.fromEntries(statuses.map(status => [status, 0]));
  for (const row of result.rows) byStatus[row.status] = Number(row.count);
  const totalBookings = Object.values(byStatus).reduce((total, count) => total + count, 0);
  res.json({ totalBookings, byStatus });
});
// Navigation badges are actual operational counts, not fabricated unread WhatsApp messages.
/**
 * Return pending requests and completed bookings awaiting staff contact.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
router.get('/navigation-counts', async (req, res) => {
  const { rows } = await pool.query(`SELECT
    COUNT(*) FILTER (WHERE status='pending') AS pending_bookings,
    COUNT(*) FILTER (WHERE status='completed' AND completion_notified_at IS NULL
      AND whatsapp_completion_notification_status <> 'accepted') AS whatsapp_attention
    FROM booking_requests`);
  res.json({ pendingBookings: Number(rows[0].pending_bookings), whatsappAttention: Number(rows[0].whatsapp_attention) });
});
// Snapshot of today's requests and current reservations, using the business timezone.
/**
 * Return the Nairobi day snapshot, current reservations, estimated values and upcoming appointments.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
router.get('/overview', async (req, res) => {
  const { rows: [summary] } = await pool.query(`WITH bounds AS (SELECT (now() AT TIME ZONE 'Africa/Nairobi')::date AS today)
    SELECT to_char(today,'YYYY-MM-DD') AS day,
      COUNT(b.id) FILTER (WHERE b.requested_date=today) AS today_bookings,
      COUNT(b.id) FILTER (WHERE b.requested_date=today AND b.status='completed') AS today_completed,
      COALESCE(SUM(b.estimated_total) FILTER (WHERE b.requested_date=today AND b.status='completed'),0) AS today_value,
      COUNT(b.id) FILTER (WHERE b.status='pending') AS pending_bookings,
      COUNT(DISTINCT b.bay) FILTER (WHERE b.requested_date=today AND b.status IN ('confirmed','in_progress')) AS reserved_bays,
      COALESCE(SUM(EXTRACT(EPOCH FROM (b.ends-b.starts))/60) FILTER (WHERE b.requested_date=today AND b.status IN ('confirmed','in_progress')),0) AS reserved_minutes,
      COUNT(b.id) FILTER (WHERE b.status='completed' AND b.completion_notified_at IS NULL
        AND b.whatsapp_completion_notification_status <> 'accepted') AS whatsapp_attention,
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
/**
 * Accept a bounded nonnegative page index from query parameters.
 * @param {string|number} value - Input or display value.
 * @returns {boolean}
 */
const validPage = value => typeof value === 'string' && /^\d{1,6}$/.test(value);
/**
 * Validate a real ISO calendar date without accepting impossible dates.
 * @param {string|number} value - Input or display value.
 * @returns {boolean}
 */
const validDate = value => {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
/**
 * Validate date and return active reservations, configured bays and requests awaiting assignment.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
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
/**
 * Return estimated booking values over 7/30/90 days, prior-period comparisons and popular items; not actual payments.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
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
/**
 * Search paginated customer aggregates grouped by normalized phone.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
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
/**
 * Return the manual completion-contact queue and persistent contact history.
 * Legacy API acceptance is shown separately; no provider errors can trigger automatic retries.
 * @param {import("express").Request} req - Filter and page query.
 * @param {import("express").Response} res - Notification counts and rows.
 * @returns {Promise<void>}
 */
router.get('/notifications', async (req, res) => {
  const { status = '', page = '0' } = req.query;
  const states = ['awaiting_contact', 'notified', 'legacy_accepted'];
  if (typeof status !== 'string' || (status && status !== 'attention' && !states.includes(status)) || !validPage(page)) return res.sendStatus(400);
  const scope = "(status='completed' OR completion_notified_at IS NOT NULL OR whatsapp_completion_notification_status='accepted')";
  const counts = (await pool.query(`SELECT ${notificationState} AS notification_status,COUNT(*) AS count
    FROM booking_requests WHERE ${scope} GROUP BY 1`)).rows;
  const byStatus = Object.fromEntries(states.map(s => [s, 0]));
  for (const r of counts) byStatus[r.notification_status] = Number(r.count);
  const { rows } = await pool.query(`SELECT id,customer_name,phone,vehicle_id,status,whatsapp_updates_opt_in,
    to_char(requested_date,'YYYY-MM-DD') AS day,${notificationState} AS notification_status,
    completion_notified_at,completion_notified_by,completion_notification_method,
    whatsapp_completion_notified_at AS legacy_accepted_at
    FROM booking_requests WHERE ${scope} AND ($1='' OR ${notificationState}=$1)
    ORDER BY CASE WHEN ${notificationState}='awaiting_contact' THEN 0 ELSE 1 END,
    COALESCE(completion_notified_at,whatsapp_completion_notified_at,updated_at,created_at) DESC,id DESC LIMIT 26 OFFSET $2`,
    [status === 'attention' ? 'awaiting_contact' : status, Number(page) * 25]);
  res.json({ byStatus, more: rows.length > 25, notifications: rows.slice(0, 25) });
});
/**
 * Update a rate or discount with the previous value guard; reject stale writes.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
router.patch('/rates', async (req, res) => {
  const { item, vehicle, amount, previous } = req.body || {};
  if (typeof item !== 'string' || typeof vehicle !== 'string' || !Number.isInteger(previous) ||
    !Number.isInteger(amount) || amount < 1 || amount > (vehicle === 'discount' ? 99 : 10000000)) return res.sendStatus(400);
  const result = await pool.query('UPDATE rates SET amount=$1 WHERE item=$2 AND vehicle=$3 AND amount=$4',
    [amount, item, vehicle, previous]);
  res.sendStatus(result.rowCount ? 204 : 409);
});
/**
 * Add a unique physical bay number; reject invalid or duplicate IDs.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
router.post('/bays', async (req, res) => {
  const id = req.body?.id;
  if (!Number.isInteger(id) || id < 1 || id > 1000) return res.sendStatus(400);
  const result = await pool.query('INSERT INTO bays VALUES($1) ON CONFLICT DO NOTHING', [id]);
  res.sendStatus(result.rowCount ? 204 : 409);
});
/**
 * Filter and paginate bookings by date, status, vehicle, text, phone or exact ID.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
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
      whatsapp_updates_opt_in,${notificationState} AS notification_status,payment_preference,deposit_percent,payment_authorized_at,
      (SELECT COALESCE(sum(p.amount_kes),0) FROM payment_attempts p WHERE p.booking_id=booking_requests.id AND p.mode='live' AND p.status='succeeded') AS paid_live,
      (SELECT COALESCE(sum(p.amount_kes),0) FROM payment_attempts p WHERE p.booking_id=booking_requests.id AND p.mode='sandbox' AND p.status='succeeded') AS paid_sandbox,
      completion_notified_at,completion_notified_by,completion_notification_method,
      whatsapp_completion_notified_at AS legacy_accepted_at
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


/**
 * Validate status and bay interval; guard against stale updates and overlapping reservations; make completed bookings available for manual contact.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
router.patch('/bookings/:id/status', async (req, res) => {
  const { status, previous } = req.body || {};
  if (!/^\d{1,18}$/.test(req.params.id) || !statuses.includes(status) ||
    !statuses.includes(previous)) return res.sendStatus(400);
  const active = ['confirmed', 'in_progress'].includes(status);
  const { bay, starts, ends } = req.body;
  /**
   * Validate HH:mm time in the business-hours range.
   * @param {unknown} t - Value to validate or test context.
   * @returns {boolean}
   */
  const validTime = t => typeof t === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t);
  if (active && (!Number.isInteger(bay) || bay < 1 || bay > 1000 ||
    !validTime(starts) || !validTime(ends) || starts >= ends)) return res.sendStatus(422);
  try {
    const result = await pool.query(`UPDATE booking_requests SET status=$1, updated_at=NOW(),
      bay=$4, starts=$5, ends=$6,
      payment_authorized_at=CASE WHEN $1='confirmed' THEN COALESCE(payment_authorized_at,now()) ELSE payment_authorized_at END
      WHERE id=$2 AND status=$3
      AND ($1 NOT IN ('confirmed','in_progress') OR
        (requested_date+$6::time > now() AT TIME ZONE 'Africa/Nairobi'
         AND ($1 <> 'confirmed' OR requested_date+$5::time >= date_trunc('minute',now() AT TIME ZONE 'Africa/Nairobi'))))
      RETURNING id,${notificationState} AS notification_status`, [status, req.params.id, previous, active ? bay : null, active ? starts : null, active ? ends : null]);
    if (!result.rowCount) return res.sendStatus(409);
    res.json({ notification: status === 'completed' ? result.rows[0].notification_status : 'not_applicable' });
  } catch (error) {
    if (error.code === '23P01') return res.sendStatus(423);
    if (error.code === '23503') return res.sendStatus(422);
    if (error.code === '23514') return res.sendStatus(422);
    if (error.code === 'P0001') return res.status(409).json({message:'This booking has an active or verified payment. Reconcile it before cancellation.'});
    throw error;
  }
});

/**
 * Record staff confirmation after successful manual contact. This route never sends a message.
 * Keep the original timestamp and staff identity on repeat requests; enforce WhatsApp consent on the server.
 * @param {import("express").Request} req - Booking ID, authenticated staff identity and contact method.
 * @param {import("express").Response} res - Result or validation/conflict status.
 * @returns {Promise<void>}
 */
router.post('/bookings/:id/mark-notified', async (req, res) => {
  const { method } = req.body || {};
  if (!/^\d{1,18}$/.test(req.params.id) || !['whatsapp','call','other'].includes(method)) return res.sendStatus(400);
  const result = await pool.query(`UPDATE booking_requests SET completion_notified_at=NOW(),
      completion_notified_by=$2,completion_notification_method=$3
    WHERE id=$1 AND status='completed' AND completion_notified_at IS NULL
      AND ($3<>'whatsapp' OR whatsapp_updates_opt_in)
    RETURNING completion_notified_at,completion_notified_by,completion_notification_method`, [req.params.id, req.staffUsername, method]);
  if (result.rowCount) return res.json({ notification: 'notified', ...result.rows[0] });
  const { rows: [current] } = await pool.query(`SELECT status,whatsapp_updates_opt_in,completion_notified_at,
    completion_notified_by,completion_notification_method FROM booking_requests WHERE id=$1`, [req.params.id]);
  if (!current) return res.sendStatus(404);
  // An identical retried confirmation succeeds without overwriting the historical record.
  if (current.status === 'completed' && current.completion_notified_at && current.completion_notification_method === method) {
    const { completion_notified_at, completion_notified_by, completion_notification_method } = current;
    return res.json({ notification: 'notified', completion_notified_at, completion_notified_by, completion_notification_method });
  }
  res.sendStatus(409);
});
/** Create a new expiring checkout link for a confirmed booking. */
router.post('/bookings/:id/payment-link',async(req,res)=>{
  if(!/^\d{1,18}$/.test(req.params.id)) return res.sendStatus(400);
  const link=await require('./payments').issueLink(req.params.id); if(!link)return res.sendStatus(409);res.json({link});
});
/** Staff-only provider verification ledger. */
router.get('/payments',async(req,res)=>res.json(await require('./payments').staffLedger()));
/** Verify an existing transfer without initiating another charge. */
router.post('/payments/:id/verify',async(req,res)=>{
  if(!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(req.params.id))return res.sendStatus(400);
  await require('./payments').reconcile(req.params.id);res.sendStatus(204);
});
module.exports = router;
