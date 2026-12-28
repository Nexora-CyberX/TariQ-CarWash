/* Pricing and booking input helpers shared by the customer interface and its tests.
   The server remains the authority for rates, validation and final estimates. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TariQBooking = api;
})(typeof globalThis === 'object' ? globalThis : this, () => {
  const zone = 'Africa/Nairobi';
  const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const timeFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function businessDate(now = new Date()) {
    const parts = dateFormatter.formatToParts(now);
    return ['year', 'month', 'day'].map(name => parts.find(p => p.type === name).value).join('-');
  }
  const money = amount => 'KES ' + Number(amount).toLocaleString('en-KE');
  function normalizePhone(value) {
    const compact = String(value || '').trim().replace(/[\s()-]/g, '');
    if (/^0[17]\d{8}$/.test(compact)) return '254' + compact.slice(1);
    if (/^\+?254[17]\d{8}$/.test(compact)) return compact.replace(/^\+/, '');
    return null;
  }
  const serviceAvailable = (service, vehicle) => Number.isSafeInteger(service?.prices?.[vehicle]) && service.prices[vehicle] > 0;
  const servicesFor = (catalog, vehicle) => catalog.services.filter(s => serviceAvailable(s, vehicle));
  const packagesFor = (catalog, vehicle) => catalog.packages.filter(p => p.includes.every(id => serviceAvailable(catalog.services.find(s => s.id === id), vehicle)));
  const startingPrice = service => Math.min(...Object.values(service.prices));
  function validateCatalog(catalog) {
    if (!catalog || !Array.isArray(catalog.vehicles) || !catalog.vehicles.length || !Array.isArray(catalog.services) || !catalog.services.length || !Array.isArray(catalog.packages)) return false;
    const validId = x => typeof x?.id === 'string' && /^[a-z][a-z0-9_]*$/.test(x.id);
    const unique = items => new Set(items.map(x => x.id)).size === items.length;
    if (!catalog.vehicles.every(v => validId(v) && typeof v.label === 'string') || !unique(catalog.vehicles)) return false;
    const vehicleIds = new Set(catalog.vehicles.map(v => v.id));
    if (!catalog.services.every(s => validId(s) && typeof s.name === 'string' && s.prices && typeof s.prices === 'object' && !Array.isArray(s.prices) && Object.keys(s.prices).length > 0 && Object.keys(s.prices).every(id => vehicleIds.has(id) && serviceAvailable(s, id))) || !unique(catalog.services)) return false;
    if (!catalog.vehicles.every(v => servicesFor(catalog, v.id).length)) return false;
    const services = new Set(catalog.services.map(s => s.id));
    return unique(catalog.packages) && catalog.packages.every(p => validId(p) && typeof p.name === 'string' && Number.isFinite(p.discount) && p.discount > 0 && p.discount < 1 && Array.isArray(p.includes) && p.includes.length > 0 && new Set(p.includes).size === p.includes.length && p.includes.every(id => services.has(id)) && catalog.vehicles.some(v => p.includes.every(id => serviceAvailable(catalog.services.find(s => s.id === id), v.id))));
  }
  function fullPrice(catalog, pkg, vehicle) {
    if (!packagesFor(catalog, vehicle).some(p => p.id === pkg.id)) return null;
    return pkg.includes.reduce((total, id) => total + catalog.services.find(s => s.id === id).prices[vehicle], 0);
  }
  function packagePrice(catalog, pkg, vehicle) {
    const full = fullPrice(catalog, pkg, vehicle);
    return full === null ? null : Math.max(1, Math.round((full * (1 - pkg.discount)) / 50)) * 50;
  }
  function reconcileSelection(catalog, state, vehicle) {
    const serviceIds = new Set(servicesFor(catalog, vehicle).map(s => s.id));
    const extras = new Set([...state.extras].filter(id => serviceIds.has(id)));
    const packageId = packagesFor(catalog, vehicle).some(p => p.id === state.packageId) ? state.packageId : null;
    return { vehicle, packageId, extras, removed: extras.size !== state.extras.size || packageId !== state.packageId };
  }
  function calculate(catalog, state) {
    const vehicle = catalog.vehicles.find(v => v.id === state.vehicle);
    if (!vehicle) return { vehicle: null, items: [], serviceIds: [], packageId: null, total: 0, saving: 0, autoMatched: false };
    const availablePackages = packagesFor(catalog, vehicle.id), availableServices = servicesFor(catalog, vehicle.id);
    const selected = availablePackages.find(p => p.id === state.packageId);
    const extras = [...new Set(state.extras)].filter(id => availableServices.some(s => s.id === id) && !selected?.includes.includes(id));
    const ids = new Set([...(selected?.includes || []), ...extras]);
    const matching = availablePackages.find(p => p.includes.length === ids.size && p.includes.every(id => ids.has(id)));
    const pkg = matching || selected, serviceIds = matching ? [] : extras;
    const items = [];
    if (pkg) items.push({ name: pkg.name + ' package', amount: packagePrice(catalog, pkg, vehicle.id) });
    for (const id of serviceIds) { const service = catalog.services.find(s => s.id === id); items.push({ name: service.name, amount: service.prices[vehicle.id] }); }
    const total = items.reduce((sum, i) => sum + i.amount, 0);
    return { vehicle, packageId: pkg?.id || null, serviceIds, items, total, saving: pkg ? Math.max(0, fullPrice(catalog, pkg, vehicle.id) - packagePrice(catalog, pkg, vehicle.id)) : 0, autoMatched: Boolean(matching && matching.id !== state.packageId), packageName: pkg?.name || null };
  }
  function validDetails(input, now = new Date()) {
    const name = String(input.name || '').trim(), phone = normalizePhone(input.phone), date = String(input.date || ''), time = String(input.time || ''), notes = String(input.notes || '').trim();
    const fail = (field, error) => ({ field, error });
    if (name.length < 2 || name.length > 100) return fail('name', 'Enter a name between 2 and 100 characters.');
    if (!phone) return fail('phone', 'Enter a valid Kenyan mobile number, for example 0712 345 678.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('date', 'Choose a requested date.');
    const day = new Date(date + 'T00:00:00Z');
    if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) return fail('date', 'Choose a valid requested date.');
    const today = businessDate(now);
    if (date < today) return fail('date', 'That date has passed. Choose today or a later date.');
    if (day.getUTCDay() === 0) return fail('date', 'We are closed on Sundays. Choose Monday to Saturday.');
    if (time && !/^(?:(?:0[7-9]|1[0-6]):[0-5]\d|17:00)$/.test(time)) return fail('time', 'Choose a preferred time between 7:00 AM and 5:00 PM Kenya time.');
    if (date === today && (time || '17:00') < timeFormatter.format(now)) return fail(time ? 'time' : 'date', 'Choose a later time or another day in Kenya.');
    if (notes.length > 500) return fail('notes', 'Notes must be 500 characters or fewer.');
    return { values: { name, phone, date, time, notes, whatsappUpdatesOptIn: input.whatsappUpdatesOptIn === true } };
  }
  function whatsappUrl(result, details, number = '254792750254') {
    const b = result.booking;
    const lines = ['Hello TariQ CarWash, I have submitted booking request #' + result.bookingId + '. This is not yet confirmed.', '', 'Name: ' + details.name, 'Phone: ' + details.phone, 'Vehicle: ' + b.vehicle, 'Services: ' + [b.package ? b.package + ' package' : '', ...b.services].filter(Boolean).join(' + '), 'Estimated total: ' + money(b.estimatedTotal), 'Requested date: ' + b.date, 'Preferred time: ' + (b.time || 'Flexible')];
    if (details.notes) lines.push('Notes: ' + details.notes);
    return 'https://wa.me/' + number + '?text=' + encodeURIComponent(lines.join('\n'));
  }
  // randomUUID requires a secure context, whereas getRandomValues is also
  // available during HTTP testing on a trusted local network.
  function requestKey(cryptoApi) {
    if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  }
  return { businessDate, money, normalizePhone, validateCatalog, serviceAvailable, servicesFor, packagesFor, startingPrice, reconcileSelection, fullPrice, packagePrice, calculate, validDetails, whatsappUrl, requestKey };
});
