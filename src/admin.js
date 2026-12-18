const express = require('express');
const {randomBytes, createHash} = require('node:crypto');
const pool = require('./config/database');
const router = express.Router();
const {authenticate} = require('./accounts');
const attempts = new Map();
const lifetime = 8 * 60 * 60 * 1000;
const digest = value => createHash('sha256').update(value).digest();
const statuses = ['pending','contacted','confirmed','in_progress','completed','cancelled'];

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
  const result = await pool.query(`
    SELECT id,customer_name,phone,vehicle_id,package_id,service_ids,estimated_total,
      to_char(requested_date,'YYYY-MM-DD') AS day, preferred_time,notes,status,bay,starts,ends
    FROM booking_requests WHERE
      ($1='' OR strpos(lower(customer_name),lower($1))>0 OR strpos(phone,$1)>0 OR id::text=$1)
      AND ($2='' OR status=$2) AND ($3='' OR requested_date::text=$3)
    ORDER BY id DESC LIMIT 26 OFFSET $4`,[q.trim(),status,date,Number(page)*25]);
  const bays = (await pool.query('SELECT id FROM bays ORDER BY id')).rows.map(r=>r.id);
  res.json({statuses,bays,more:result.rows.length>25,bookings:result.rows.slice(0,25)});
});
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
      bay=$4, starts=$5, ends=$6 WHERE id=$2 AND status=$3
      AND ($1 NOT IN ('confirmed','in_progress') OR
        (requested_date+$6::time > now() AT TIME ZONE 'Africa/Nairobi'
         AND ($1 <> 'confirmed' OR requested_date+$5::time >= date_trunc('minute',now() AT TIME ZONE 'Africa/Nairobi'))))
      RETURNING id`,[status,req.params.id,previous,active?bay:null,active?starts:null,active?ends:null]);
    res.sendStatus(result.rowCount ? 204 : 409);
  } catch (error) {
    if (error.code==='23P01') return res.sendStatus(423);
    if (error.code==='23503') return res.sendStatus(422);
    throw error;
  }
});
module.exports = router;
