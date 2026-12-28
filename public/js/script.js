'use strict';
const C = window.TariQBooking;
const el = id => document.getElementById(id);
const form = el('booking-form'), state = { vehicle: null, packageId: null, extras: new Set() };
let catalog = null, step = 1, loading = false, saving = false, receiptVisible = false;
const pendingKeys = new Map();
const packageDescriptions = { quick: 'Everyday exterior and interior care', full: 'A deeper clean, inside and out', showroom: 'Comprehensive exterior and interior care', bike_quick: 'Exterior wash and wheel care', bike_full: 'A thorough clean with engine and chain care', bike_showroom: 'Complete motorcycle detailing and finish' };
const nextLabels = { 1: 'Continue to services', 2: 'Continue to your details', 3: 'Review booking' };
const stepHints = { 1: 'Select the vehicle you want cleaned.', 2: 'Select at least one package or service.', 3: 'You can review your details before submitting.', 4: 'Your request is saved only when you submit.' };
const node = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const selectedService = id => catalog.services.find(s => s.id === id);
const selectedPackage = id => catalog.packages.find(p => p.id === id);
const selection = () => C.calculate(catalog, state);
function line(name, value, cls = 'summary-item') {
  const row = node('div', cls); row.append(node('span', '', name), node('strong', '', value)); return row;
}
function openingStatus(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Nairobi', weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const val = type => parts.find(p => p.type === type).value, day = val('weekday'), hour = Number(val('hour')) + Number(val('minute')) / 60;
  if (day !== 'Sunday' && hour >= 7 && hour < 17) return { open: true, text: 'Open now · until 5 PM' };
  if (day !== 'Sunday' && hour < 7) return { open: false, text: 'Closed now · opens today at 7 AM' };
  return { open: false, text: 'Closed now · opens ' + (day === 'Saturday' ? 'Monday' : 'tomorrow') + ' at 7 AM' };
}
function renderOpening() {
  const status = openingStatus(); el('open-status').textContent = status.text; el('open-status').classList.toggle('is-open', status.open);
}
function setServiceGroup(group) {
  const bike = group === 'motorcycle';
  el('car-service-grid').hidden = bike; el('motorcycle-service-grid').hidden = !bike;
  el('car-services-tab').setAttribute('aria-pressed', String(!bike)); el('motorcycle-services-tab').setAttribute('aria-pressed', String(bike));
}
function changeVehicle(vehicle) {
  const next = C.reconcileSelection(catalog, state, vehicle);
  Object.assign(state, { vehicle: next.vehicle, packageId: next.packageId, extras: next.extras });
  el('vehicle-change-note').hidden = !next.removed;
  return next.removed;
}
function buildCatalog() {
  const vehicles = catalog.vehicles.map(v => {
    const label = node('label', 'vehicle-option'), radio = node('input');
    radio.type = 'radio'; radio.name = 'vehicle'; radio.value = v.id; radio.checked = state.vehicle === v.id;
    const surface = node('span', 'vehicle-card'), icon = node('span', 'vehicle-silhouette ' + v.id); icon.setAttribute('aria-hidden', 'true'); icon.append(node('i'), node('i'));
    surface.append(icon, node('strong', '', v.label)); label.append(radio, surface); return label;
  });
  el('vehicle-options').replaceChildren(...vehicles);
  el('package-list').replaceChildren(...catalog.packages.map(p => {
    const b = node('button', 'package-card'); b.type = 'button'; b.dataset.package = p.id; b.setAttribute('aria-pressed', 'false');
    const heading = node('span', 'package-card-heading'); heading.append(node('span', 'package-name', p.name), node('span', 'package-description', packageDescriptions[p.id] || 'Combined service package'));
    const included = node('span', 'package-includes'); included.setAttribute('role', 'list');
    p.includes.forEach(id => { const item = node('span', 'package-included-item', selectedService(id).name); item.setAttribute('role', 'listitem'); included.append(item); });
    b.append(heading, node('span', 'package-price'), node('span', 'package-save'), included, node('span', 'package-choice', 'Choose package')); return b;
  }));
  el('service-list').replaceChildren(...catalog.services.map(s => {
    const label = node('label', 'service-option'), input = node('input'); input.type = 'checkbox'; input.value = s.id;
    label.append(input, node('span', 'service-name', s.name), node('span', 'service-price')); return label;
  }));
  document.querySelectorAll('[data-price-for]').forEach(n => {
    const service = selectedService(n.dataset.priceFor);
    n.textContent = service ? 'From ' + C.money(C.startingPrice(service)) : 'See pricing';
  });
  document.querySelectorAll('[data-pick-service]').forEach(b => { b.disabled = !selectedService(b.dataset.pickService); });
}
function renderVehiclePreview() {
  const preview = el('vehicle-preview'), rates = node('div', 'preview-rates');
  if (!state.vehicle) { preview.hidden = true; return; }
  for (const pkg of C.packagesFor(catalog, state.vehicle)) {
    const item = node('div'); item.append(node('span', '', pkg.name), node('strong', '', C.money(C.packagePrice(catalog, pkg, state.vehicle)))); rates.append(item);
  }
  preview.replaceChildren(node('h4', '', 'Package prices for this vehicle'), rates); preview.hidden = false;
}
function updatePrices() {
  if (!catalog) return;
  const pkg = selectedPackage(state.packageId);
  if (pkg) pkg.includes.forEach(id => state.extras.delete(id));
  const s = selection();
  el('vehicle-options').querySelectorAll('input').forEach(r => r.checked = r.value === state.vehicle);
  el('selected-vehicle-text').textContent = s.vehicle ? s.vehicle.label + ' · Prices in KES' : 'Choose your vehicle first';
  el('package-list').querySelectorAll('.package-card').forEach(card => {
    const p = selectedPackage(card.dataset.package), amount = C.packagePrice(catalog, p, state.vehicle);
    card.hidden = amount === null; card.disabled = amount === null; if (amount === null) return;
    const saving = C.fullPrice(catalog, p, state.vehicle) - amount;
    card.querySelector('.package-price').textContent = C.money(amount);
    card.querySelector('.package-save').textContent = saving > 0 ? 'Save ' + C.money(saving) : 'Package price';
    const explicit = state.packageId === p.id && !s.autoMatched, matched = s.autoMatched && s.packageId === p.id;
    card.setAttribute('aria-pressed', String(explicit || matched)); card.classList.toggle('is-matched', matched);
    card.querySelector('.package-choice').textContent = matched ? 'Matched automatically' : explicit ? 'Selected · Remove' : 'Choose package';
  });
  el('service-list').querySelectorAll('.service-option').forEach(row => {
    const input = row.querySelector('input'), included = Boolean(pkg?.includes.includes(input.value)), selected = state.extras.has(input.value);
    const service = selectedService(input.value), available = C.serviceAvailable(service, state.vehicle);
    row.hidden = !available; if (!available) { input.checked = false; input.disabled = true; return; }
    input.checked = included || selected; input.disabled = included; row.classList.toggle('is-included', included); row.classList.toggle('is-selected', selected);
    row.querySelector('.service-price').textContent = included ? 'Included' : C.money(service.prices[state.vehicle]);
  });
  el('package-match').hidden = !s.autoMatched;
  el('package-match').textContent = s.autoMatched ? s.packageName + ' price automatically applied to your matching services.' : '';
  el('selection-summary').textContent = s.vehicle ? s.vehicle.label : 'Choose a vehicle and services';
  el('booking-summary').replaceChildren(...(s.items.length ? s.items.map(i => line(i.name, C.money(i.amount))) : [node('p', 'muted', 'No services selected yet.')]));
  el('summary-savings').hidden = s.saving <= 0; el('summary-savings').textContent = 'Package savings: ' + C.money(s.saving);
  el('total').textContent = C.money(s.total); renderVehiclePreview();
  document.querySelectorAll('[data-pick-service]').forEach(b => {
    const included = Boolean(pkg?.includes.includes(b.dataset.pickService)) || state.extras.has(b.dataset.pickService);
    b.textContent = included ? 'Selected · Edit' : 'Select +'; b.setAttribute('aria-label', (included ? 'Edit selected ' : 'Select ') + (selectedService(b.dataset.pickService)?.name || 'service'));
  });
  updateActions();
}
function updateActions() {
  const ready = Boolean(catalog) && !loading && !saving && !receiptVisible;
  const hasServices = Boolean(catalog && selection().items.length);
  el('continue-booking').hidden = step === 4;
  el('continue-booking').disabled = !ready || (step === 2 && !hasServices);
  el('continue-booking').textContent = (nextLabels[step] || 'Continue') + ' →';
  el('request-booking').hidden = step !== 4;
  el('request-booking').disabled = !ready || !hasServices;
  el('request-booking').textContent = saving ? 'Saving request…' : 'Request booking →';
  el('previous-step').hidden = step === 1; el('previous-step').disabled = !ready;
  el('edit-selection').hidden = step < 3; el('edit-selection').disabled = !ready;
  el('step-hint').textContent = stepHints[step];
  document.querySelectorAll('[data-step-link]').forEach(b => {
    const n = Number(b.dataset.stepLink); b.disabled = !ready || n >= step;
    if (n === step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    b.classList.toggle('is-done', n < step); b.querySelector('.step-number').textContent = n < step ? '✓' : String(n);
  });
  updateMobileBar();
}
function clearMessage() { el('form-message').textContent = ''; }
function showError(text, field) {
  const msg = el('form-message'); msg.textContent = text; msg.className = 'form-message error';
  if (field) { const target = el(field); target.setAttribute('aria-invalid', 'true'); target.focus(); } else msg.focus();
}
function showStep(target, focus = true) {
  if (!catalog || saving || receiptVisible || target < 1 || target > 4) return;
  step = target; clearMessage();
  document.querySelectorAll('[data-step-panel]').forEach(p => p.hidden = Number(p.dataset.stepPanel) !== step);
  if (step === 4) renderReview();
  updatePrices();
  if (focus) { el('booking-workspace').scrollIntoView({ block: 'start' }); document.querySelector('[data-step-panel="' + step + '"] .step-title').focus({ preventScroll: true }); }
}
function formDetails() {
  return C.validDetails({ name: el('name').value, phone: el('phone').value, date: el('date').value, time: el('time').value, notes: el('notes').value, whatsappUpdatesOptIn: el('whatsapp-updates').checked });
}
function renderReview() {
  const s = selection(), details = formDetails();
  if (details.error) return;
  const d = details.values;
  el('review-details').replaceChildren(...[
    ['Name', d.name], ['Mobile', '+' + d.phone], ['Vehicle', s.vehicle.label], ['Services', s.items.map(i => i.name).join('\n')],
    ['Requested date', d.date], ['Preferred time', d.time ? d.time + ' EAT' : 'Flexible'], ['Notes', d.notes || 'None'],
    ['WhatsApp updates', d.whatsappUpdatesOptIn ? 'Opted in' : 'Not opted in']
  ].map(([a, b]) => line(a, b, 'review-row')));
}
function advance() {
  if (!catalog || saving || receiptVisible) return;
  if (step === 1) { showStep(2); return; }
  if (step === 2) {
    if (!selection().items.length) { showError('Choose at least one package or individual service.'); return; }
    showStep(3); return;
  }
  if (step === 3) {
    el('date').min = C.businessDate(); const check = formDetails();
    if (check.error) { showError(check.error, check.field); return; }
    showStep(4);
  }
}
function chooseService(id) {
  if (!catalog || saving || !selectedService(id)) return;
  if (receiptVisible) resetBooking(false);
  const service = selectedService(id);
  if (!C.serviceAvailable(service, state.vehicle)) changeVehicle(catalog.vehicles.find(v => C.serviceAvailable(service, v.id)).id);
  setServiceGroup(state.vehicle === 'motorcycle' ? 'motorcycle' : 'car');
  const pkg = selectedPackage(state.packageId);
  if (!pkg?.includes.includes(id)) state.extras.add(id);
  // Keep the user on vehicle selection until they have chosen the vehicle type.
  showStep(step === 1 ? 1 : 2);
  if (location.hash !== '#prices') history.replaceState(null, '', location.pathname + location.search + '#prices');
}
async function loadCatalog() {
  if (loading) return;
  loading = true; el('catalog-error').hidden = true; el('booking-workspace').setAttribute('aria-busy', 'true'); updateActions();
  try {
    const response = await fetch('/api/catalog', { headers: { Accept: 'application/json' } });
    if (!response.ok) throw Error('Catalog unavailable');
    const data = await response.json(); if (!C.validateCatalog(data)) throw Error('Invalid catalog');
    catalog = data; state.vehicle = catalog.vehicles[0].id;
    const params = new URLSearchParams(location.search), requested = params.get('service'), requestedVehicle = params.get('vehicle');
    if (catalog.vehicles.some(v => v.id === requestedVehicle)) changeVehicle(requestedVehicle);
    if (requested && selectedService(requested)) {
      const service = selectedService(requested);
      if (!C.serviceAvailable(service, state.vehicle)) changeVehicle(catalog.vehicles.find(v => C.serviceAvailable(service, v.id)).id);
      state.extras.add(requested);
    }
    setServiceGroup(state.vehicle === 'motorcycle' ? 'motorcycle' : 'car');
    buildCatalog(); loading = false; showStep(1, false);
  } catch {
    catalog = null; el('catalog-error').hidden = false;
    document.querySelectorAll('[data-pick-service]').forEach(b => { b.disabled = true; });
    el('vehicle-options').replaceChildren(node('p', 'muted', 'Current prices are unavailable.'));
    el('booking-summary').replaceChildren(node('p', 'muted', 'Booking is unavailable until prices load.'));
  } finally { loading = false; el('booking-workspace').setAttribute('aria-busy', 'false'); updateActions(); }
}
async function requestIdentity(body) {
  // Only persist hashed fingerprints. HTTP LAN browsers cannot use SubtleCrypto,
  // so keep their identical-request retry keys in page memory instead.
  const persist = typeof crypto.subtle?.digest === 'function';
  const slot = persist ? 'booking-' + Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body)))).join('-') : 'memory:' + body;
  function reserve() {
    const now = Date.now(); let record = pendingKeys.get(slot); if (persist) try { record = JSON.parse(localStorage.getItem(slot)) || record; } catch { }
    if (!record || record.until <= now) record = { key: C.requestKey(crypto), until: now + 86400000 };
    pendingKeys.set(slot, record); if (persist) try { localStorage.setItem(slot, JSON.stringify(record)); } catch { }
    return { slot, key: record.key, persist };
  }
  return persist && navigator.locks ? navigator.locks.request(slot, reserve) : reserve();
}
function setSaving(value) {
  saving = value; document.querySelector('.configurator-main').inert = value;
  el('booking-workspace').setAttribute('aria-busy', String(value));
  updateActions();
}
function showReceipt(result, d) {
  receiptVisible = true; const b = result.booking;
  el('receipt-message').textContent = 'Request #' + result.bookingId + ' has been saved. Our team will contact you to confirm availability.';
  el('receipt-details').replaceChildren(...[
    ['Reference', '#' + result.bookingId], ['Status', 'Pending confirmation'], ['Vehicle', b.vehicle],
    ['Services', [b.package ? b.package + ' package' : '', ...b.services].filter(Boolean).join('\n')],
    ['Estimated total', C.money(b.estimatedTotal)], ['Requested date', b.date], ['Preferred time', b.time ? b.time + ' EAT' : 'Flexible']
  ].map(([a, value]) => line(a, value, 'review-row')));
  el('receipt-whatsapp').href = C.whatsappUrl(result, d);
  el('booking-workspace').hidden = true; el('booking-receipt').hidden = false;
  el('receipt-title').focus({ preventScroll: true }); el('booking-receipt').scrollIntoView({ block: 'start' }); updateMobileBar();
}
async function submitBooking(event) {
  event.preventDefault(); if (!catalog || saving || receiptVisible) return;
  if (step !== 4) { advance(); return; }
  const s = selection(), check = formDetails();
  if (!s.items.length) { showStep(2); showError('Choose at least one service.'); return; }
  if (check.error) { showStep(3); showError(check.error, check.field); return; }
  const details = check.values;
  clearMessage(); setSaving(true);
  try {
    const body = JSON.stringify({ ...details, vehicleId: state.vehicle, packageId: s.packageId, serviceIds: [...s.serviceIds].sort() });
    const { slot, key, persist } = await requestIdentity(body);
    const response = await fetch('/api/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body });
    const result = await response.json();
    if (!response.ok || !result.success) { setSaving(false); showError(result.message || 'We could not save your request. Please try again.'); return; }
    const record = { key, until: Date.now() + 60000 }; pendingKeys.set(slot, record);
    if (persist) try { localStorage.setItem(slot, JSON.stringify(record)); } catch { }
    showReceipt(result, details);
  } catch {
    setSaving(false); showError('We could not connect to the booking service. Please try again.');
  } finally { setSaving(false); }
}
function resetBooking(focus = true) {
  if (saving) return;
  receiptVisible = false; el('booking-receipt').hidden = true; el('receipt-whatsapp').removeAttribute('href');
  el('booking-workspace').hidden = false; form.reset(); state.vehicle = catalog.vehicles[0].id; state.packageId = null; state.extras.clear();
  el('vehicle-change-note').hidden = true;
  el('date').min = C.businessDate(); form.querySelectorAll('[aria-invalid]').forEach(e => e.removeAttribute('aria-invalid'));
  showStep(1, focus);
}
function inBookingView() {
  const r = el('prices').getBoundingClientRect();
  return r.top < window.innerHeight * .72 && r.bottom > window.innerHeight * .28;
}
function updateMobileBar() {
  const inside = inBookingView(), b = el('mobile-book');
  el('mobile-action-bar').classList.toggle('in-booking', inside);
  if (!inside) { b.textContent = 'Book a wash ↗'; b.disabled = false; return; }
  if (receiptVisible) { b.textContent = 'View saved request'; b.disabled = false; return; }
  if (!catalog) { b.textContent = loading ? 'Loading prices…' : 'See pricing'; b.disabled = loading; return; }
  b.textContent = (saving ? 'Saving request…' : C.money(selection().total) + ' · ' + (step === 4 ? 'View total & submit' : step === 1 ? 'Choose services' : step === 2 ? 'Continue' : 'Review'));
  b.disabled = saving || (step === 2 && !selection().items.length);
}
el('vehicle-options').addEventListener('change', e => { if (saving || !catalog?.vehicles.some(v => v.id === e.target.value)) return; changeVehicle(e.target.value); clearMessage(); updatePrices(); });
el('package-list').addEventListener('click', e => { const b = e.target.closest('[data-package]'); if (!b || saving || !C.packagesFor(catalog, state.vehicle).some(p => p.id === b.dataset.package)) return; state.packageId = state.packageId === b.dataset.package ? null : b.dataset.package; clearMessage(); updatePrices(); });
el('service-list').addEventListener('change', e => { if (saving || !C.serviceAvailable(selectedService(e.target.value), state.vehicle)) return; if (e.target.checked) state.extras.add(e.target.value); else state.extras.delete(e.target.value); clearMessage(); updatePrices(); });
el('clear-selection').addEventListener('click', () => { if (saving) return; state.packageId = null; state.extras.clear(); clearMessage(); updatePrices(); });
el('change-vehicle').addEventListener('click', () => showStep(1));
el('edit-selection').addEventListener('click', () => showStep(2));
el('previous-step').addEventListener('click', () => showStep(step - 1));
el('continue-booking').addEventListener('click', advance);
document.querySelectorAll('[data-step-link]').forEach(b => b.addEventListener('click', () => { const target = Number(b.dataset.stepLink); if (target < step) showStep(target); }));
document.querySelectorAll('[data-pick-service]').forEach(b => b.addEventListener('click', () => chooseService(b.dataset.pickService)));
el('car-services-tab').addEventListener('click', () => setServiceGroup('car'));
el('motorcycle-services-tab').addEventListener('click', () => setServiceGroup('motorcycle'));
el('catalog-retry').addEventListener('click', loadCatalog);
el('new-booking').addEventListener('click', () => resetBooking());
form.addEventListener('input', e => { e.target.removeAttribute('aria-invalid'); clearMessage(); });
form.addEventListener('submit', submitBooking);
el('mobile-book').addEventListener('click', () => {
  if (!inBookingView()) { el('prices').scrollIntoView({ block: 'start' }); return; }
  if (receiptVisible) { el('booking-receipt').scrollIntoView({ block: 'start' }); return; }
  if (!catalog) { el('prices').scrollIntoView({ block: 'start' }); return; }
  if (step === 4) { el('request-booking').scrollIntoView({ block: 'center' }); el('request-booking').focus({ preventScroll: true }); return; }
  advance();
});
let mobileScheduled = false; window.addEventListener('scroll', () => { if (!mobileScheduled) { mobileScheduled = true; requestAnimationFrame(() => { mobileScheduled = false; updateMobileBar(); }); } }, { passive: true });
window.addEventListener('resize', updateMobileBar);
el('date').min = C.businessDate();
renderOpening(); setInterval(renderOpening, 60000); loadCatalog();
