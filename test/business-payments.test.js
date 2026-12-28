/** @file Business profile, immutable whole-KES deposit calculation, and mocked Daraja regression tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DATABASE_URL ||= 'postgresql://localhost/carwash_test';
const { defaults, isOpenDay } = require('../public/js/business-profile');
const { validateProfile } = require('../src/business');
const { amountDue } = require('../src/payments');
const { createBooking, catalog } = require('../src/booking');
const mpesa = require('../src/mpesa');

test('business settings validate local branding, opening days and deposit policy', () => {
  const p = validateProfile({ ...defaults, name:'New Owner Wash', days:[0,1,1],open:'08:00',close:'16:00',depositPercent:35 });
  assert.deepEqual(p.days,[0,1]);
  assert.equal(isOpenDay('2027-01-03',p),true);
  assert.equal(isOpenDay('2027-01-05',p),false);
  assert.throws(()=>validateProfile({...defaults,depositPercent:100}),/Deposit/);
  assert.throws(()=>validateProfile({...defaults,logo:'/images/../secret.png'}),/Logo/);
  assert.throws(()=>validateProfile({...defaults,open:'18:00'}),/hours/);
  const request={name:'Test Customer',phone:'0712345678',vehicleId:'saloon',packageId:'quick',serviceIds:[],date:'2027-01-03',time:'09:00'};
  assert.ok(createBooking(request,'2027-01-01',{...catalog,business:p}).total>0);
  assert.throws(()=>createBooking({...request,time:'07:30'},'2027-01-01',{...catalog,business:p}),/08:00/);
});

test('deposit and outstanding amounts are calculated exclusively from fixed quote and verified collections', () => {
  assert.deepEqual(amountDue(2500,30,'deposit',0,'deposit'),{amount:750,purpose:'deposit'});
  assert.deepEqual(amountDue(2500,30,'deposit',750,'balance'),{amount:1750,purpose:'balance'});
  assert.deepEqual(amountDue(2501,30,'deposit',0,'deposit'),{amount:751,purpose:'deposit'});
  assert.deepEqual(amountDue(2500,30,'full',0,'full'),{amount:2500,purpose:'full'});
  assert.equal(amountDue(2500,30,'full',0,'deposit'),null);
  assert.equal(amountDue(2500,30,'deposit',2500,'balance'),null);
  assert.equal(amountDue(2500,30,'deposit',750,'deposit'),null);
  assert.equal(amountDue(2500,0,'deposit',0,'deposit'),null);
});

test('Daraja request uses Nairobi timestamp, server-selected amount and authenticated checkout query; no live calls',async t=>{
  const originalFetch=globalThis.fetch; const env={...process.env};
  t.after(()=>{globalThis.fetch=originalFetch;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);});
  Object.assign(process.env,{MPESA_ENV:'sandbox',MPESA_ENABLE_LIVE:'false',MPESA_SHORTCODE:'174379',MPESA_PARTY_B:'',MPESA_CONSUMER_KEY:'test-key',MPESA_CONSUMER_SECRET:'test-secret',MPESA_PASSKEY:'test-passkey',MPESA_TRANSACTION_TYPE:'CustomerPayBillOnline',PUBLIC_BASE_URL:'https://example.test'});
  assert.equal(mpesa.timestamp(new Date('2026-12-28T21:02:03Z')),'20261229000203');
  const requests=[];
  globalThis.fetch=async(url,options)=>{requests.push({url,options});return {ok:true,json:async()=>url.includes('/oauth/')?{access_token:'fake-oauth'}:{ResponseCode:'0',CheckoutRequestID:'checkout-1',MerchantRequestID:'merchant-1',ResultCode:'0'}};};
  const c=mpesa.configuration();assert.equal(c.mode,'sandbox');
  await mpesa.initiate(c,{amount:750,phone:'254712345678',reference:'B123',callback:'https://example.test/api/payments/callback/fake'});
  const stk=JSON.parse(requests[1].options.body);assert.equal(stk.Amount,750);assert.equal(stk.PhoneNumber,'254712345678');assert.equal(stk.BusinessShortCode,'174379');assert.equal(requests[1].options.headers.Authorization,'Bearer fake-oauth');
  assert.ok(stk.TransactionDesc.length<=13);
  await mpesa.queryCheckout(c,'checkout-1');assert.equal(JSON.parse(requests[3].options.body).CheckoutRequestID,'checkout-1');
  assert.ok(requests.every(r=>r.url.startsWith('https://sandbox.safaricom.co.ke/')));
  delete process.env.PUBLIC_BASE_URL;
  await mpesa.checkSandboxAuthentication();
  assert.equal(requests.length,5);
  assert.ok(requests[4].url.includes('/oauth/'));
  process.env.MPESA_ENV='live';assert.throws(()=>mpesa.configuration(),/disabled/);
  await assert.rejects(()=>mpesa.checkSandboxAuthentication(),/sandbox/);
});

test('verification records success only when the provider returns matching checkout and merchant IDs',async t=>{
  const pool=require('../src/config/database'), payments=require('../src/payments');
  const original={query:pool.query,config:mpesa.configuration,provider:mpesa.queryCheckout};
  t.after(()=>{pool.query=original.query;mpesa.configuration=original.config;mpesa.queryCheckout=original.provider;});
  const updates=[];
  pool.query=async(sql,args)=>{if(sql.includes('last_checked_at=now()'))return {rows:[{checkout_id:'checkout-1',merchant_request_id:'merchant-1'}]};updates.push({sql,args});return {rows:[]};};
  mpesa.configuration=()=>({mode:'sandbox',shortcode:'174379'});
  mpesa.queryCheckout=async()=>({ok:true,body:{ResponseCode:'0',ResultCode:'0',CheckoutRequestID:'forged',MerchantRequestID:'merchant-1'}});
  await payments.reconcile('test-id');assert.equal(updates.length,0);
  mpesa.queryCheckout=async()=>({ok:true,body:{ResponseCode:'0',ResultCode:'0',CheckoutRequestID:'checkout-1',MerchantRequestID:'wrong'}});
  await payments.reconcile('test-id');assert.equal(updates.length,0);
  mpesa.queryCheckout=async()=>({ok:true,body:{ResponseCode:'0',ResultCode:'0',CheckoutRequestID:'checkout-1',MerchantRequestID:'merchant-1'}});
  await payments.reconcile('test-id');assert.equal(updates.length,1);assert.match(updates[0].sql,/status='succeeded'/);
});
