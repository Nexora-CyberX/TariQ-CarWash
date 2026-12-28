/**
 * @file Customer-facing calculator, HTML, gallery, phone controls and network-context regression tests.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../public/js/booking-calculator');
const { catalog, createBooking } = require('../src/booking');
const now = new Date('2027-01-01T10:00:00Z');
const details = { name: 'Example Customer', phone: '0712 345 678', date: '2027-01-04', time: '09:30', notes: '', whatsappUpdatesOptIn: false };

/**
 * Regression scenario: live catalog validates sparse vehicle rates and rejects missing, invalid or incompatible references.
 * @returns {void}
 */
test('live catalog validates sparse vehicle rates and rejects missing, invalid or incompatible references', () => {
  assert.equal(C.validateCatalog(catalog), true);
  const bad = structuredClone(catalog); bad.services[0].prices.suv = 0;
  assert.equal(C.validateCatalog(bad), false);
  const invalid = structuredClone(catalog); invalid.packages[0].includes.push('unknown');
  assert.equal(C.validateCatalog(invalid), false);
});

/**
 * Regression scenario: calculator matches server pricing for every nonempty service combination and vehicle.
 * @returns {void}
 */
test('calculator matches server pricing for every nonempty service combination and vehicle', () => {
  for (const vehicle of catalog.vehicles) {
    const services = C.servicesFor(catalog, vehicle.id), packages = C.packagesFor(catalog, vehicle.id);
    for (let bitset = 1; bitset < (1 << services.length); bitset++) {
      const extras = services.filter((_, i) => bitset & (1 << i)).map(s => s.id);
      const estimate = C.calculate(catalog, { vehicle: vehicle.id, packageId: null, extras: new Set(extras) });
      const server = createBooking({ ...details, vehicleId: vehicle.id, packageId: estimate.packageId, serviceIds: estimate.serviceIds }, now, catalog);
      assert.equal(estimate.total, server.total);
      assert.equal(estimate.packageId, server.packageId);
      assert.equal(estimate.items.reduce((sum, i) => sum + i.amount, 0), estimate.total);
    }
    for (const pkg of packages) {
      const extras = new Set(services.map(s => s.id));
      const estimate = C.calculate(catalog, { vehicle: vehicle.id, packageId: pkg.id, extras });
      const server = createBooking({ ...details, vehicleId: vehicle.id, packageId: estimate.packageId, serviceIds: estimate.serviceIds }, now, catalog);
      assert.equal(estimate.total, server.total);
      assert.equal(estimate.packageId, vehicle.id === 'motorcycle' ? 'bike_showroom' : 'showroom');
      assert.deepEqual(estimate.serviceIds, []);
    }
  }
});

/**
 * Regression scenario: calculator uses updated catalog prices, applies rounded discounts and does not show false savings.
 * @returns {void}
 */
test('calculator uses updated catalog prices, applies rounded discounts and does not show false savings', () => {
  const updated = structuredClone(catalog); updated.services.find(s => s.id === 'body').prices.saloon = 700;
  const state = { vehicle: 'saloon', packageId: 'quick', extras: new Set(['body', 'engine']) };
  const estimate = C.calculate(updated, state), server = createBooking({ ...details, vehicleId: state.vehicle, packageId: estimate.packageId, serviceIds: estimate.serviceIds }, now, updated);
  assert.equal(estimate.total, server.total); assert.deepEqual(estimate.serviceIds, ['engine']);
  assert.equal(estimate.saving, C.fullPrice(updated, updated.packages[0], 'saloon') - C.packagePrice(updated, updated.packages[0], 'saloon'));
  assert.equal(C.calculate(updated, { vehicle: 'saloon', packageId: null, extras: new Set() }).total, 0);
});

/**
 * Regression scenario: customer validation respects Nairobi dates, Sunday closure, phone and consent.
 * @returns {void}
 */
test('customer validation respects Nairobi dates, Sunday closure, phone and consent', () => {
  assert.equal(C.businessDate(new Date('2027-01-01T21:01:00Z')), '2027-01-02');
  const result = C.validDetails(details, now); assert.equal(result.values.phone, '254712345678'); assert.equal(result.values.whatsappUpdatesOptIn, false);
  assert.equal(C.validDetails({ ...details, whatsappUpdatesOptIn: true }, now).values.whatsappUpdatesOptIn, true);
  assert.equal(C.validDetails({ ...details, date: '2027-01-03' }, now).field, 'date');
  assert.equal(C.validDetails({ ...details, date: '2027-01-01', time: '09:30' }, now).field, 'time');
  assert.equal(C.validDetails({ ...details, date: '2027-01-01', time: '' }, new Date('2027-01-01T15:00:00Z')).field, 'date');
  assert.equal(C.validDetails({ ...details, time: '18:00' }, now).field, 'time');
  assert.equal(C.validDetails({ ...details, phone: 'abc' }, now).field, 'phone');
});

/**
 * Regression scenario: WhatsApp receipt uses saved request values and never claims a confirmed appointment.
 * @returns {void}
 */
test('WhatsApp receipt uses saved request values and never claims a confirmed appointment', () => {
  const saved = { bookingId: '19', booking: { vehicle: 'Saloon / hatchback', package: 'Quick Clean', services: ['Engine Wash'], estimatedTotal: 950, date: '2027-01-04', time: '09:30' } };
  const url = new URL(C.whatsappUrl(saved, { ...details, phone: '254712345678' }));
  assert.equal(url.origin, 'https://wa.me'); assert.equal(url.pathname, '/254792750254');
  assert.match(url.searchParams.get('text'), /request #19/); assert.match(url.searchParams.get('text'), /not yet confirmed/); assert.match(url.searchParams.get('text'), /KES 950/);
});

/**
 * Regression scenario: client HTML has four stages, separate receipt and a linked script for each asset.
 * @returns {void}
 */
test('client HTML has four stages, separate receipt and a linked script for each asset', () => {
  const root = path.join(__dirname, '../public'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), gallery = fs.readFileSync(path.join(root, 'gallery.html'), 'utf8');
  assert.deepEqual([...html.matchAll(/data-step-panel="(\d+)"/g)].map(m => Number(m[1])), [1, 2, 3, 4]);
  assert.match(html, /id="booking-receipt"[^>]*hidden/);
  for (const page of [html, gallery]) {
    const ids = [...page.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]); assert.equal(ids.length, new Set(ids).size);
    for (const m of page.matchAll(/(?:src|href)="(\/(?:js|css|images)\/[^"]+)"/g)) {
      assert.ok(fs.existsSync(path.join(root, decodeURIComponent(m[1]))), 'Missing local asset ' + m[1]);
    }
  }
  const js = fs.readFileSync(path.join(root, 'js/script.js'), 'utf8');
  for (const [_, id] of js.matchAll(/\bel\('([^']+)'\)/g)) assert.ok(html.includes('id="' + id + '"'), 'Missing home id ' + id);
  const galleryJs = fs.readFileSync(path.join(root, 'js/gallery-detail.js'), 'utf8');
  for (const [_, id] of galleryJs.matchAll(/\bel\('([^']+)'\)/g)) assert.ok(gallery.includes('id="' + id + '"'), 'Missing gallery id ' + id);
  for (const [_, asset] of galleryJs.matchAll(/(?:before|after): '([^']+)'/g)) assert.ok(fs.existsSync(path.join(root, decodeURIComponent(asset))), 'Missing gallery photo ' + asset);
});
/**
 * Regression scenario: motorcycle catalog contains only approved services and exact package totals.
 * @returns {void}
 */
test('motorcycle catalog contains only approved services and exact package totals', () => {
  assert.deepEqual(C.servicesFor(catalog, 'motorcycle').map(x => x.id), ['bike_body', 'bike_engine', 'bike_rims', 'bike_chain', 'bike_polish', 'bike_seat']);
  assert.deepEqual(C.packagesFor(catalog, 'motorcycle').map(x => [x.id, C.packagePrice(catalog, x, 'motorcycle')]), [['bike_quick', 350], ['bike_full', 850], ['bike_showroom', 1350]]);
  assert.deepEqual(C.packagesFor(catalog, 'motorcycle').map(x => C.fullPrice(catalog, x, 'motorcycle') - C.packagePrice(catalog, x, 'motorcycle')), [50, 150, 300]);
  assert.equal(C.packagePrice(catalog, catalog.packages[0], 'motorcycle'), null);
  assert.equal(C.startingPrice(catalog.services.find(s => s.id === 'bike_body')), 250);
  const invalid = structuredClone(catalog); invalid.packages[0].includes.push('bike_body'); assert.equal(C.validateCatalog(invalid), false);
});

/**
 * Regression scenario: switching vehicles removes incompatible selections and preserves eligible car choices.
 * @returns {void}
 */
test('switching vehicles removes incompatible selections and preserves eligible car choices', () => {
  const prior = { vehicle: 'saloon', packageId: 'quick', extras: new Set(['engine']) };
  const car = C.reconcileSelection(catalog, prior, 'suv');
  assert.equal(car.removed, false); assert.deepEqual([...car.extras], ['engine']); assert.equal(car.packageId, 'quick');
  const bike = C.reconcileSelection(catalog, prior, 'motorcycle');
  assert.equal(bike.removed, true); assert.equal(bike.packageId, null); assert.equal(bike.extras.size, 0);
  assert.equal(C.calculate(catalog, { vehicle: 'motorcycle', packageId: 'quick', extras: new Set(['body', 'bike_rims']) }).total, 150);
  assert.equal(C.reconcileSelection(catalog, { vehicle: 'motorcycle', packageId: 'bike_full', extras: new Set(['bike_seat']) }, 'van').removed, true);
});

/**
 * Regression scenario: motorcycle card and detail pages connect all six services to the booking workflow.
 * @returns {void}
 */
test('motorcycle card and detail pages connect all six services to the booking workflow', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../public/js/gallery-detail.js'), 'utf8');
  for (const service of C.servicesFor(catalog, 'motorcycle')) {
    assert.ok(html.includes('data-pick-service="' + service.id + '"'));
    assert.ok(html.includes('/gallery.html?service=' + service.id));
    assert.match(js, new RegExp('\\b' + service.id + '\\s*:\\s*\\{\\s*name\\s*:'));
  }
  const receipt = { bookingId: '42', booking: { vehicle: 'Motorcycle / Sport Bike', package: 'Full Bike Clean', services: [], estimatedTotal: 850, date: '2027-01-04', time: null } };
  const msg = new URL(C.whatsappUrl(receipt, details)).searchParams.get('text');
  assert.match(msg, /Motorcycle \/ Sport Bike/); assert.match(msg, /Full Bike Clean/); assert.match(msg, /KES 850/);
});

/**
 * Regression scenario: all motorcycle gallery pairs load, compare, expand and preserve their booking links.
 * @returns {Promise<void>}
 */
test('all motorcycle gallery pairs load, compare, expand and preserve their booking links', async () => {
  const vm = require('node:vm');
  const root = path.join(__dirname, '../public');
  const code = fs.readFileSync(path.join(root, 'js/gallery-detail.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const paths = new Set();
  for (const service of C.servicesFor(catalog, 'motorcycle')) {
    const id = service.id;
    const elements = new Map();
    /**
     * Construct a minimal mock gallery element.
     * @returns {Object}
     */
    const element = () => ({
      hidden: false, open: false, attrs: {}, handlers: {}, children: [], value: '50', textContent: '',
      style: { values: {}, setProperty(key, value) { this.values[key] = value; } },
      addEventListener(name, handler) { this.handlers[name] = handler; },
      setAttribute(key, value) { this.attrs[key] = value; },
      getAttribute(key) { return key === 'src' ? this.src : this.attrs[key]; },
      removeAttribute(key) { delete this[key]; delete this.attrs[key]; },
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      showModal() { this.open = true; },
      close() { this.open = false; this.handlers.close?.(); },
      focus() { }
    });
    /**
     * Return or create the mock element with the given ID.
     * @param {string} id - Stable identifier or HTML element ID.
     * @returns {Object}
     */
    const get = id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
    const servicesLink = element();
    const document = { title: '', getElementById: get, createElement: element, querySelectorAll: () => [servicesLink] };
    vm.runInNewContext(code, { document, window: { location: { search: '?service=' + id }, TariQBooking: C }, URLSearchParams, fetch: async () => ({ ok: true, json: async () => catalog }) });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(get('service-content').hidden, false);
    assert.equal(get('comparison-slider').hidden, false);
    assert.equal(get('comparison-grid').hidden, true);
    assert.match(document.title, /Gallery/);
    assert.equal(servicesLink.href, '/?vehicle=motorcycle#services');
    const before = get('slider-before').src, after = get('slider-after').src;
    assert.match(before, /before\.jpeg$/); assert.match(after, /after\.jpeg$/);
    assert.notEqual(before, after);
    for (const src of [before, after]) {
      assert.ok(fs.existsSync(path.join(root, decodeURIComponent(src))), src);
      assert.ok(!paths.has(src), 'Photo reused across services');
      paths.add(src);
    }
    get('comparison-range').value = '72'; get('comparison-range').handlers.input();
    assert.equal(get('comparison-slider').style.values['--comparison'], '72%');
    get('side-mode').handlers.click();
    assert.equal(get('comparison-grid').hidden, false);
    assert.equal(get('before-image').src, before); assert.equal(get('after-image').src, after);
    get('full-after').handlers.click();
    assert.equal(get('photo-dialog').open, true); assert.equal(get('full-image').src, after);
    get('photo-close').handlers.click(); assert.equal(get('photo-dialog').open, false);
    assert.equal(get('gallery-book-link').href, '/?service=' + id + '&vehicle=motorcycle#prices');
    assert.equal(get('gallery-start').textContent, C.money(C.startingPrice(service)));
    const card = html.match(new RegExp('<article class="service-card bike-service-card">\\s*<a\\s+class="service-media"\\s+href="/gallery.html\\?service=' + id + '"[^>]*>\\s*<img\\s+src="([^"]+)"'));
    assert.ok(card, 'Missing photo card for ' + id);
    assert.ok(fs.existsSync(path.join(root, decodeURIComponent(card[1]))), card[1]);
  }
  assert.equal(paths.size, 12);
});

/**
 * Regression scenario: homepage and gallery use an accessible phone icon with the original tel link.
 * @returns {void}
 */
test('homepage and gallery use an accessible phone icon with the original tel link', () => {
  for (const page of ['index.html', 'gallery.html']) {
    const html = fs.readFileSync(path.join(__dirname, '../public', page), 'utf8');
    const match = html.match(/<a class="header-phone"([^>]*)>([\s\S]*?)<\/a>/);
    assert.ok(match, page);
    assert.match(match[1], /href="tel:\+254792750254"/);
    assert.match(match[1], /aria-label="Call TariQ CarWash at 0792 750 254"/);
    assert.match(match[2], /<svg/);
    assert.doesNotMatch(match[2], />\s*0792 750 254\s*</);
  }
});

/**
 * Regression scenario: centered services selector preserves both accessible category controls and grids.
 * @returns {void}
 */
test('centered services selector preserves both accessible category controls and grids', () => {
  const vm = require('node:vm');
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../public/css/style.css'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../public/js/script.js'), 'utf8');
  const intro = html.match(/<div class="services-heading">([\s\S]*?)<\/div>\s*<\/div>/);
  assert.ok(intro);
  assert.match(intro[1], /id="services-heading"/);
  assert.match(intro[1], /class="services-description"/);
  assert.match(intro[1], /id="car-services-tab"\s+aria-pressed="true"\s+aria-controls="car-service-grid"/);
  assert.match(intro[1], /id="motorcycle-services-tab"\s+aria-pressed="false"\s+aria-controls="motorcycle-service-grid"/);
  assert.match(html, /<div id="motorcycle-service-grid"[^>]* hidden>/);
  assert.match(css, /\.services-heading\s*\{\s*text-align\s*:\s*center/);
  assert.match(css, /@keyframes service-category-enter/);
  const elements = Object.fromEntries(['car-service-grid', 'motorcycle-service-grid', 'car-services-tab', 'motorcycle-services-tab'].map(id => [id, { hidden: false, attrs: {}, setAttribute(key, value) { this.attrs[key] = value; } }]));
  const switcher = js.match(/function setServiceGroup\(group\)\s*\{[\s\S]*?\r?\n\}/)[0];
  const context = { el: id => elements[id] };
  vm.createContext(context);
  vm.runInContext(switcher + ';setServiceGroup("motorcycle")', context);
  assert.equal(elements['car-service-grid'].hidden, true);
  assert.equal(elements['motorcycle-service-grid'].hidden, false);
  assert.equal(elements['motorcycle-services-tab'].attrs['aria-pressed'], 'true');
  vm.runInContext('setServiceGroup("car")', context);
  assert.equal(elements['car-service-grid'].hidden, false);
  assert.equal(elements['motorcycle-service-grid'].hidden, true);
  assert.equal(elements['car-services-tab'].attrs['aria-pressed'], 'true');
});

/**
 * Regression scenario: pricing and booking uses the matching centered introduction without changing the booking flow.
 * @returns {void}
 */
test('pricing and booking uses the matching centered introduction without changing the booking flow', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../public/css/style.css'), 'utf8');
  assert.match(html, /<section id="prices" class="booking-section" aria-labelledby="booking-heading">/);
  assert.match(html, /<div class="booking-heading">\s*<p class="section-kicker">Pricing &amp; booking<\/p>\s*<h2 id="booking-heading">Build your wash\.<\/h2>\s*<p class="booking-description">[^<]*Kenyan shillings\.<\/p>/);
  assert.match(css, /\.booking-heading,\s*\.services-heading\s*\{\s*text-align\s*:\s*center/);
  assert.match(css, /\.booking-description,\s*\.services-description\s*\{\s*max-width\s*:\s*540px;\s*margin\s*:\s*15px auto 0/);
  assert.deepEqual([...html.matchAll(/data-step-link="(\d+)"/g)].map(m => Number(m[1])), [1, 2, 3, 4]);
  assert.deepEqual([...html.matchAll(/data-step-panel="(\d+)"/g)].map(m => Number(m[1])), [1, 2, 3, 4]);
});

/**
 * Regression scenario: HTTP phone testing generates valid random request IDs and keeps identical retry keys in memory.
 * @returns {Promise<void>}
 */
test('HTTP phone testing generates valid random request IDs and keeps identical retry keys in memory', async () => {
  const { webcrypto } = require('node:crypto');
  const vm = require('node:vm');
  const script = fs.readFileSync(path.join(__dirname, '../public/js/script.js'), 'utf8');
  const fn = script.match(/async function requestIdentity\(body\)\s*\{[\s\S]*?\r?\n\}/)[0];
  const crypto = { getRandomValues: bytes => webcrypto.getRandomValues(bytes) };
  const fakeStorage = { getItem() { assert.fail('LAN request details must not be persisted'); }, setItem() { assert.fail('LAN request details must not be persisted'); } };
  const context = { C, crypto, pendingKeys: new Map(), navigator: {}, localStorage: fakeStorage };
  vm.createContext(context);
  vm.runInContext(fn, context);
  const body = JSON.stringify({ name: 'Test Customer', vehicle: 'saloon' });
  const first = await context.requestIdentity(body);
  assert.match(first.key, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(first.persist, false);
  assert.equal((await context.requestIdentity(body)).key, first.key);
  assert.notEqual((await context.requestIdentity(body + 'different')).key, first.key);
  const store = new Map();
  const secure = { C, crypto: webcrypto, TextEncoder, pendingKeys: new Map(), navigator: {}, localStorage: { getItem: key => store.get(key) || null, setItem: (key, value) => store.set(key, value) } };
  vm.createContext(secure); vm.runInContext(fn, secure);
  const normal = await secure.requestIdentity(body);
  assert.equal(normal.persist, true);
  assert.match(normal.slot, /^booking-(\d+-){31}\d+$/);
  assert.equal(store.size, 1);
  assert.doesNotMatch(normal.slot, /Test Customer/);
  secure.pendingKeys.clear();
  assert.equal((await secure.requestIdentity(body)).key, normal.key);
});
