const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

test('HTTP booking workflow in an isolated PostgreSQL session', {
  skip: process.env.npm_lifecycle_event !== 'test:db' && !process.env.RUN_DB_TESTS
}, async t => {
  const apiEnvNames = ['WHATSAPP_ACCESS_TOKEN','WHATSAPP_PHONE_NUMBER_ID',
    'WHATSAPP_GRAPH_API_VERSION','WHATSAPP_COMPLETION_TEMPLATE','WHATSAPP_COMPLETION_LANGUAGE'];
  const previousApiEnv = Object.fromEntries(apiEnvNames.map(name=>[name,process.env[name]]));
  const originalFetch = globalThis.fetch;
  for (const [name,value] of Object.entries({
    WHATSAPP_ACCESS_TOKEN:'test-token',
    WHATSAPP_PHONE_NUMBER_ID:'123456789',
    WHATSAPP_GRAPH_API_VERSION:'v23.0',
    WHATSAPP_COMPLETION_TEMPLATE:'tariq_booking_completed',
    WHATSAPP_COMPLETION_LANGUAGE:'en'
  })) process.env[name]=value;
  const sentMessages = [];
  let rejectNextWhatsAppMessage = true;
  globalThis.fetch = async (url,options) => {
    if (String(url).startsWith('https://graph.facebook.com/')) {
      sentMessages.push({url,options});
      if (rejectNextWhatsAppMessage) {
        rejectNextWhatsAppMessage = false;
        return {ok:false,status:503};
      }
      return {ok:true,json:async()=>({messages:[{id:'wamid.test'}]})};
    }
    return originalFetch(url,options);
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
    for (const [name,value] of Object.entries(previousApiEnv)) {
      if (value===undefined) delete process.env[name];
      else process.env[name]=value;
    }
  });
  await client.query('CREATE TEMP TABLE booking_requests (LIKE public.booking_requests INCLUDING ALL)');
  await client.query(`ALTER TABLE pg_temp.booking_requests
    ADD COLUMN IF NOT EXISTS whatsapp_updates_opt_in boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS whatsapp_completion_notification_status text NOT NULL DEFAULT 'not_sent',
    ADD COLUMN IF NOT EXISTS whatsapp_completion_notification_error text,
    ADD COLUMN IF NOT EXISTS whatsapp_completion_message_id text,
    ADD COLUMN IF NOT EXISTS whatsapp_completion_notified_at timestamptz`);
  for (const table of ['staff','staff_sessions','rates','bays']) {
    await client.query('CREATE TEMP TABLE '+table+' (LIKE public.'+table+' INCLUDING ALL)');
  }
  pool.query = client.query.bind(client);
  await require('../src/rates').seed();
  await require('../src/accounts').add('tester',process.env.ADMIN_PASSWORD);
  const url = 'http://127.0.0.1:' + server.address().port + '/api';
  const catalog = await (await fetch(url+'/catalog')).json();
  assert.deepEqual([catalog.vehicles.length,catalog.services.length,catalog.packages.length],[3,6,3]);
  const key = randomUUID();
  const data = {name:'Test Customer',phone:'0712345678',vehicleId:'saloon',
    packageId:'quick',serviceIds:['engine'],date:'2099-01-05',total:1,
    whatsappUpdatesOptIn:true};
  const post = body => fetch(url+'/bookings',{method:'POST',
    headers:{'Content-Type':'application/json','Idempotency-Key':key}, body:JSON.stringify(body)});
  assert.equal((await post({})).status,400);
  const results = await Promise.all([post(data),post(data)]);
  assert.deepEqual(results.map(r => r.status).sort(),[200,201]);
  const [a,b] = await Promise.all(results.map(r => r.json()));
  assert.equal(a.bookingId,b.bookingId);
  assert.equal(a.booking.estimatedTotal,950);
  assert.equal((await post({...data,name:'Different'})).status,409);
  assert.equal((await post({...data,whatsappUpdatesOptIn:false})).status,409);
  assert.deepEqual((await client.query('SELECT status FROM pg_temp.booking_requests')).rows,[{status:'pending'}]);
  const admin = url+'/admin';
  const headers = {'Content-Type':'application/json','X-Staff':'1'};
  const login = password => fetch(admin+'/login',{headers,method:'POST',body:JSON.stringify({username:'tester',password})});
  assert.equal((await fetch(admin+'/bookings')).status,401);
  assert.equal((await fetch(admin+'/statistics')).status,401);
  assert.equal((await login('wrong')).status,401);
  const auth = await login(process.env.ADMIN_PASSWORD);
  assert.equal(auth.status,204);
  headers.Cookie = auth.headers.get('set-cookie').split(';')[0];
  const list = await (await fetch(admin+'/bookings?status=pending&q=test&date=2099-01-05',{headers})).json();
  assert.equal(list.bookings.length,1);
  const send = (path,body,method='POST') => fetch(admin+path,{headers,method,body:JSON.stringify(body)});
  assert.equal((await send('/bays',{id:1})).status,204);
  assert.equal((await send('/rates',{item:'engine',vehicle:'saloon',previous:500,amount:600},'PATCH')).status,204);
  assert.equal((await (await post(data)).json()).booking.estimatedTotal,950);
  const other = await (await fetch(url+'/bookings',{method:'POST',
    headers:{'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify(data)})).json();
  assert.equal(other.booking.estimatedTotal,1050);
  const patch = (previous,status) => fetch(admin+'/bookings/'+a.bookingId+'/status',{
    headers,method:'PATCH',body:JSON.stringify({previous,status,bay:1,starts:'09:00',ends:'10:00'})});
  assert.equal((await patch('pending','unknown')).status,400);
  assert.equal((await patch('pending','confirmed')).status,200);
  const path = '/bookings/'+other.bookingId+'/status';
  const slot = {status:'confirmed',previous:'pending',bay:1,starts:'09:30',ends:'10:30'};
  assert.equal((await send(path,slot,'PATCH')).status,423);
  assert.equal((await send(path,{...slot,starts:'10:00'},'PATCH')).status,200);
  assert.equal((await patch('pending','cancelled')).status,409);
  assert.equal((await patch('confirmed','in_progress')).status,200);
  const completed = await patch('in_progress','completed');
  assert.equal(completed.status,200);
  const completionResult = await completed.json();
  assert.equal(completionResult.notification,'failed');
  assert.match(completionResult.notificationError,/HTTP 503/);
  assert.equal(sentMessages.length,1);
  const retried = await send('/bookings/'+a.bookingId+'/notify-completed',{});
  assert.equal(retried.status,200);
  assert.equal((await retried.json()).notification,'accepted');
  assert.equal(sentMessages.length,2);
  const repeatedCompletion = await patch('completed','completed');
  assert.equal((await repeatedCompletion.json()).notification,'accepted');
  assert.equal(sentMessages.length,2);
  assert.deepEqual((await client.query(`SELECT whatsapp_updates_opt_in,
    whatsapp_completion_notification_status,whatsapp_completion_message_id
    FROM pg_temp.booking_requests WHERE id=$1`,[a.bookingId])).rows,[{
      whatsapp_updates_opt_in:true,
      whatsapp_completion_notification_status:'accepted',
      whatsapp_completion_message_id:'wamid.test'
    }]);
  const noConsentKey = randomUUID();
  const noConsentResponse = await fetch(url+'/bookings',{method:'POST',
    headers:{'Content-Type':'application/json','Idempotency-Key':noConsentKey},
    body:JSON.stringify({...data,whatsappUpdatesOptIn:false})});
  const noConsentBooking = await noConsentResponse.json();
  const noConsentCompletion = await fetch(admin+'/bookings/'+noConsentBooking.bookingId+'/status',{
    headers,method:'PATCH',
    body:JSON.stringify({previous:'pending',status:'completed',bay:1,starts:'09:00',ends:'10:00'})
  });
  assert.equal((await noConsentCompletion.json()).notification,'not_opted_in');
  assert.equal(sentMessages.length,2);
  const statistics = await (await fetch(admin+'/statistics',{headers})).json();
  assert.equal(statistics.totalBookings,3);
  assert.deepEqual(statistics.byStatus,{
    pending:0,contacted:0,confirmed:1,in_progress:0,completed:2,cancelled:0
  });
  assert.equal((await fetch(admin+'/logout',{headers,method:'POST',body:'{}'})).status,204);
  assert.equal((await fetch(admin+'/bookings',{headers})).status,401);
  await assert.rejects(client.query("UPDATE pg_temp.booking_requests SET status='invalid'"),{code:'23514'});
});
