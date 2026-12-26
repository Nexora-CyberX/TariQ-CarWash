const express = require('express');
const {randomBytes, createHash, generateKeySync} = require('node:crypto');
const pool = require('./config/database');
const router = express.Router();
const {authenticate} = require('./accounts');
const {sendCompletionNotification} = require('./whatsapp');
const attempts = new Map();
const lifetime = 8 * 60 * 60 * 1000;
const digest = value => createHash('sha256').update(value).digest();
const statuses = ['pending','contacted','confirmed','in_progress','completed','cancelled'];
const {normalizePhoneSearch} = require('./phone');

router.use((req,res,next) => {
  res.set('Cache-Control','no-store');
  if (req.method !== 'GET' && (req.get('X-Staff') !== '1' || !req.is('application/json'))) {
    return res.sendStatus(403);
  }
  for (const [ip,entry] of attempts) if (entry.until <= Date.now()) attempts.delete(ip);
  req.sessionKey = req.headers.cookie?.match(/(?:^|; *)tariqStaff=([a-f0-9]{64})(?:;|$)/)?.[1];
  next();
});

router.post('/login',async (req,res) => {
  const entry = attempts.get(req.ip) || {count:0,until:Date.now()+600000};
  if (entry.count >= 6) return res.sendStatus(429);
  entry.count++;
  attempts.set(req.ip,entry);
  const {username,password} = req.body || {};
  if (!await authenticate(username,password)) {
    return res.sendStatus(401);
  }
  attempts.delete(req.ip);
  await pool.query('DELETE FROM staff_sessions WHERE expires_at<=now() OR token_hash=$1',[digest(req.sessionKey || '').toString('hex')]);
  const token = randomBytes(32).toString('hex');
  await pool.query("INSERT INTO staff_sessions VALUES($1,$2,now()+interval '8 hours')",
    [digest(token).toString('hex'),username]);
  res.cookie('tariqStaff',token,{httpOnly:true,secure:req.secure || process.env.NODE_ENV==='production',
    sameSite:'strict',path:'/api/admin',maxAge:lifetime});
  res.sendStatus(204);
});


router.use(async (req,res,next) => {
  if (!req.sessionKey) return res.sendStatus(401);
  req.tokenHash = digest(req.sessionKey).toString('hex');
  const result = await pool.query('SELECT username FROM staff_sessions WHERE token_hash=$1 AND expires_at>now()', [req.tokenHash]);
  if (!result.rowCount) return res.sendStatus(401);
  next();
});
router.post('/logout',async (req,res) => {
  await pool.query('DELETE FROM staff_sessions WHERE token_hash=$1',[req.tokenHash]);
  res.clearCookie('tariqStaff',{path:'/api/admin'});
  res.sendStatus(204);
});
router.get('/settings',async (req,res) => {
  const rates = (await pool.query('SELECT * FROM rates ORDER BY item,vehicle')).rows;
  const bays = (await pool.query('SELECT id FROM bays ORDER BY id')).rows.map(r=>r.id);
  res.json({rates,bays});
});
router.get('/statistics',async (req,res) => {
  const result = await pool.query('SELECT status,COUNT(*) AS count FROM booking_requests GROUP BY status');
  const byStatus = Object.fromEntries(statuses.map(status=>[status,0]));
  for (const row of result.rows) byStatus[row.status] = Number(row.count);
  const totalBookings = Object.values(byStatus).reduce((total,count)=>total+count,0);
  res.json({totalBookings,byStatus});
});
router.patch('/rates',async (req,res) => {
  const {item,vehicle,amount,previous} = req.body || {};
  if (typeof item!=='string' || typeof vehicle!=='string' || !Number.isInteger(previous) ||
      !Number.isInteger(amount) || amount<1 || amount>(vehicle==='discount'?99:10000000)) return res.sendStatus(400);
  const result = await pool.query('UPDATE rates SET amount=$1 WHERE item=$2 AND vehicle=$3 AND amount=$4',
    [amount,item,vehicle,previous]);
  res.sendStatus(result.rowCount ? 204 : 409);
});
router.post('/bays',async (req,res) => {
  const id = req.body?.id;
  if (!Number.isInteger(id) || id<1 || id>1000) return res.sendStatus(400);
  const result = await pool.query('INSERT INTO bays VALUES($1) ON CONFLICT DO NOTHING',[id]);
  res.sendStatus(result.rowCount ? 204 : 409);
});
router.get('/bookings',async (req,res) => {
  const {q='',status='',date='',page='0'} = req.query;
  if (![q,status,date,page].every(v => typeof v==='string') || q.length>100 ||
      (status && !statuses.includes(status)) || !/^\d{1,6}$/.test(page)) return res.sendStatus(400);
  const searchText = q.trim();
  const phoneSearch = normalizePhoneSearch(searchText);
  const phoneDigits = /^[+\d\s().-]+$/.test(searchText)
    ? searchText.replace(/\D/g,'')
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
    ORDER BY id DESC LIMIT 26 OFFSET $6`,[searchText,status,date,phonePrefix,phoneDigits,Number(page)*25]);
  const bays = (await pool.query('SELECT id FROM bays ORDER BY id')).rows.map(r=>r.id);
  res.json({statuses,bays,more:result.rows.length>25,bookings:result.rows.slice(0,25)});
});


async function deliverCompletionNotification(id) {
  const claim = await pool.query(`
    UPDATE booking_requests SET whatsapp_completion_notification_status='sending',updated_at=NOW(),
      whatsapp_completion_notification_error=NULL
    WHERE id=$1 AND status='completed' AND whatsapp_updates_opt_in
      AND whatsapp_completion_notification_status='pending'
    RETURNING customer_name,phone`,[id]);

  if (!claim.rowCount) {
    const result = await pool.query(`SELECT whatsapp_updates_opt_in,
        whatsapp_completion_notification_status,whatsapp_completion_notification_error
      FROM booking_requests WHERE id=$1`,[id]);
    const booking = result.rows[0];
    if (!booking) return {status:'not_found'};
    if (!booking.whatsapp_updates_opt_in) return {status:'not_opted_in'};
    return {
      status:booking.whatsapp_completion_notification_status,
      error:booking.whatsapp_completion_notification_error
    };
  }

  try {
    const messageId = await sendCompletionNotification({
      bookingId:id,
      customerName:claim.rows[0].customer_name,
      phone:claim.rows[0].phone
    });
    await pool.query(`UPDATE booking_requests SET
        whatsapp_completion_notification_status='accepted',
        whatsapp_completion_message_id=$2,whatsapp_completion_notified_at=NOW(),
        whatsapp_completion_notification_error=NULL,updated_at=NOW()
      WHERE id=$1 AND whatsapp_completion_notification_status='sending'`,[id,messageId]);
    return {status:'accepted'};
  } catch (error) {
    console.error('WhatsApp completion notification failed for booking #'+id+':',error.message);
    await pool.query(`UPDATE booking_requests SET
        whatsapp_completion_notification_status='failed',
        whatsapp_completion_notification_error=$2,updated_at=NOW()
      WHERE id=$1 AND whatsapp_completion_notification_status='sending'`,[id,error.message]);
    return {status:'failed',error:error.message};
  }
}

router.patch('/bookings/:id/status',async (req,res) => {
  const {status,previous} = req.body || {};
  if (!/^\d{1,18}$/.test(req.params.id) || !statuses.includes(status) ||
      !statuses.includes(previous)) return res.sendStatus(400);
  const active = ['confirmed','in_progress'].includes(status);
  const {bay,starts,ends} = req.body;
  const validTime = t => typeof t==='string' && /^(0[7-9]|1[0-6]):[0-5]\d$|^17:00$/.test(t);
  if (active && (!Number.isInteger(bay) || bay<1 || bay>1000 ||
      !validTime(starts) || !validTime(ends) || starts>=ends)) return res.sendStatus(422);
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
      RETURNING id`,[status,req.params.id,previous,active?bay:null,active?starts:null,active?ends:null]);
    if (!result.rowCount) return res.sendStatus(409);
    const notification = status === 'completed'
      ? await deliverCompletionNotification(result.rows[0].id)
      : {status:'not_applicable'};
    res.json({notification:notification.status,notificationError:notification.error});
  } catch (error) {
    if (error.code==='23P01') return res.sendStatus(423);
    if (error.code==='23503') return res.sendStatus(422);
    throw error;
  }
});

router.post('/bookings/:id/notify-completed',async (req,res) => {
  if (!/^\d{1,18}$/.test(req.params.id)) return res.sendStatus(400);
  const result = await pool.query(`UPDATE booking_requests SET
      whatsapp_completion_notification_status='pending',
      whatsapp_completion_notification_error=NULL,updated_at=NOW()
    WHERE id=$1 AND status='completed' AND whatsapp_updates_opt_in
      AND (whatsapp_completion_notification_status IN ('failed','pending') OR
        (whatsapp_completion_notification_status='sending'
          AND updated_at < NOW()-interval '1 minute'))
    RETURNING id`,[req.params.id]);
  if (!result.rowCount) {
    const current = await pool.query(`SELECT status,whatsapp_updates_opt_in,
        whatsapp_completion_notification_status,whatsapp_completion_notification_error
      FROM booking_requests WHERE id=$1`,[req.params.id]);
    const booking = current.rows[0];
    if (!booking) return res.sendStatus(404);
    if (!booking.whatsapp_updates_opt_in) {
      return res.status(409).json({notification:'not_opted_in'});
    }
    return res.json({
      notification:booking.whatsapp_completion_notification_status,
      notificationError:booking.whatsapp_completion_notification_error
    });
  }
  const notification = await deliverCompletionNotification(result.rows[0].id);
  res.json({notification:notification.status,notificationError:notification.error});
});
module.exports = router;
