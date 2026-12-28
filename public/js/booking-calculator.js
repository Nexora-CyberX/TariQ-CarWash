/**
 * @file Pure customer catalog, pricing, validation and secure request-key helpers; server remains authoritative.
 */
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
  /**
   * Format the date in the Nairobi business timezone.
   * @param {Date} [now] - Reference instant; defaults to the current time.
   * @returns {string}
   */
  function businessDate(now = new Date()) {
    const parts = dateFormatter.formatToParts(now);
    return ['year', 'month', 'day'].map(name => parts.find(p => p.type === name).value).join('-');
  }
  /**
   * Format a KES amount for display.
   * @param {number} amount - Amount or signed day offset, depending on the operation.
   * @returns {string}
   */
  const money = amount => 'KES ' + Number(amount).toLocaleString('en-KE');
  /**
   * Normalize a valid Kenyan mobile phone number.
   * @param {string|number} value - Input or display value.
   * @returns {string|null}
   */
  function normalizePhone(value) {
    const compact = String(value || '').trim().replace(/[\s()-]/g, '');
    if (/^0[17]\d{8}$/.test(compact)) return '254' + compact.slice(1);
    if (/^\+?254[17]\d{8}$/.test(compact)) return compact.replace(/^\+/, '');
    return null;
  }
  /**
   * Check a positive integer rate for the specified vehicle.
   * @param {Object} service - Service catalog entry.
   * @param {string} vehicle - Vehicle category identifier.
   * @returns {boolean}
   */
  const serviceAvailable = (service, vehicle) => Number.isSafeInteger(service?.prices?.[vehicle]) && service.prices[vehicle] > 0;
  /**
   * Return vehicle-compatible services.
   * @param {Object} catalog - Validated vehicle, service and package catalog.
   * @param {string} vehicle - Vehicle category identifier.
   * @returns {Object[]}
   */
  const servicesFor = (catalog, vehicle) => catalog.services.filter(s => serviceAvailable(s, vehicle));
  /**
   * Return packages with all included services available to this vehicle.
   * @param {Object} catalog - Validated vehicle, service and package catalog.
   * @param {string} vehicle - Vehicle category identifier.
   * @returns {Object[]}
   */
  const packagesFor = (catalog, vehicle) => catalog.packages.filter(p => p.includes.every(id => serviceAvailable(catalog.services.find(s => s.id === id), vehicle)));
  /**
   * Return minimum configured service price across compatible vehicles.
   * @param {Object} service - Service catalog entry.
   * @returns {number}
   */
  const startingPrice = service => Math.min(...Object.values(service.prices));
  /**
   * Validate catalog structure, unique IDs, positive rates and package references.
   * @param {Object} catalog - Validated vehicle, service and package catalog.
   * @returns {boolean}
   */
  function validateCatalog(catalog) {
    if (!catalog || !Array.isArray(catalog.vehicles) || !catalog.vehicles.length || !Array.isArray(catalog.services) || !catalog.services.length || !Array.isArray(catalog.packages)) return false;
    /**
     * Check for a stable lowercase catalog identifier.
     * @param {unknown} x - Catalog record.
     * @returns {boolean}
     */
    const validId = x => typeof x?.id === 'string' && /^[a-z][a-z0-9_]*$/.test(x.id);
    /**
     * Check whether catalog identifiers are unique.
     * @param {Object[]} items - Catalog entries.
     * @returns {boolean}
     */
    const unique = items => new Set(items.map(x => x.id)).size === items.length;
    if (!catalog.vehicles.every(v => validId(v) && typeof v.label === 'string') || !unique(catalog.vehicles)) return false;
    const vehicleIds = new Set(catalog.vehicles.map(v => v.id));
    if (!catalog.services.every(s => validId(s) && typeof s.name === 'string' && s.prices && typeof s.prices === 'object' && !Array.isArray(s.prices) && Object.keys(s.prices).length > 0 && Object.keys(s.prices).every(id => vehicleIds.has(id) && serviceAvailable(s, id))) || !unique(catalog.services)) return false;
    if (!catalog.vehicles.every(v => servicesFor(catalog, v.id).length)) return false;
    const services = new Set(catalog.services.map(s => s.id));
    return unique(catalog.packages) && catalog.packages.every(p => validId(p) && typeof p.name === 'string' && Number.isFinite(p.discount) && p.discount > 0 && p.discount < 1 && Array.isArray(p.includes) && p.includes.length > 0 && new Set(p.includes).size === p.includes.length && p.includes.every(id => services.has(id)) && catalog.vehicles.some(v => p.includes.every(id => serviceAvailable(catalog.services.find(s => s.id === id), v.id))));
  }
  /**
   * Sum individual package service rates, or return null if incompatible.
   * @param {Object} catalog - Validated vehicle, service and package catalog.
   * @param {Object} pkg - Package definition.
   * @param {string} vehicle - Vehicle category identifier.
   * @returns {number|null}
   */
  function fullPrice(catalog, pkg, vehicle) {
    if (!packagesFor(catalog, vehicle).some(p => p.id === pkg.id)) return null;
    return pkg.includes.reduce((total, id) => total + catalog.services.find(s => s.id === id).prices[vehicle], 0);
  }
  /**
   * Apply discount and the same KES 50 rounding as the server.
   * @param {Object} catalog - Validated vehicle, service and package catalog.
   * @param {Object} pkg - Package definition.
   * @param {string} vehicle - Vehicle category identifier.
   * @returns {number|null}
   */
  function packagePrice(catalog, pkg, vehicle) {
    const full = fullPrice(catalog, pkg, vehicle);
    return full === null ? null : Math.max(1, Math.round((full * (1 - pkg.discount)) / 50)) * 50;
  }
  /**
   * Remove incompatible selections when the vehicle changes and report removals.
   * @param {Object} catalog - Validated vehicle, service and package catalog.
   * @param {Object} state - Current vehicle and service selection.
   * @param {string} vehicle - Vehicle category identifier.
   * @returns {Object}
   */
  function reconcileSelection(catalog, state, vehicle) {
    const serviceIds = new Set(servicesFor(catalog, vehicle).map(s => s.id));
    const extras = new Set([...state.extras].filter(id => serviceIds.has(id)));
    const packageId = packagesFor(catalog, vehicle).some(p => p.id === state.packageId) ? state.packageId : null;
    return { vehicle, packageId, extras, removed: extras.size !== state.extras.size || packageId !== state.packageId };
  }
  /**
   * Compute itemized estimate, package auto-match, extra services and savings.
   * @param {Object} catalog - Validated vehicle, service and package catalog.
   * @param {Object} state - Current vehicle and service selection.
   * @returns {Object}
   */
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
  /**
   * Normalize and validate input fields, Nairobi date/time and consent; return values or a field error.
   * @param {Object} input - Form values or input element.
   * @param {Date} [now] - Reference instant; defaults to the current time.
   * @returns {Object}
   */
  function validDetails(input, now = new Date(), business = (typeof globalThis !== 'undefined' && globalThis.TariQBusiness?.current()) || { days:[1,2,3,4,5,6],open:'07:00',close:'17:00' }) {
    const name = String(input.name || '').trim(), phone = normalizePhone(input.phone), date = String(input.date || ''), time = String(input.time || ''), notes = String(input.notes || '').trim();
    /**
     * Create the field validation result.
     * @param {string} field - Invalid form control identifier.
     * @param {string} error - Error message.
     * @returns {Object}
     */
    const fail = (field, error) => ({ field, error });
    if (name.length < 2 || name.length > 100) return fail('name', 'Enter a name between 2 and 100 characters.');
    if (!phone) return fail('phone', 'Enter a valid Kenyan mobile number, for example 0712 345 678.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('date', 'Choose a requested date.');
    const day = new Date(date + 'T00:00:00Z');
    if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) return fail('date', 'Choose a valid requested date.');
    const today = businessDate(now);
    if (date < today) return fail('date', 'That date has passed. Choose today or a later date.');
    if (!business.days.includes(day.getUTCDay())) return fail('date', 'We are closed on this day. Choose an open day.');
    if (time && (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) || time < business.open || time > business.close)) return fail('time', 'Choose a preferred time between ' + business.open + ' and ' + business.close + ' Kenya time.');
    if (date === today && (time || business.close) < timeFormatter.format(now)) return fail(time ? 'time' : 'date', 'Choose a later time or another day in Kenya.');
    if (notes.length > 500) return fail('notes', 'Notes must be 500 characters or fewer.');
    return { values: { name, phone, date, time, notes, whatsappUpdatesOptIn: input.whatsappUpdatesOptIn === true } };
  }
  /**
   * Build customer-initiated WhatsApp follow-up from saved receipt and validated details.
   * @param {Object} result - Server result.
   * @param {Object} details - Validated customer details.
   * @param {string} [number] - Business phone digits.
   * @returns {string}
   */
  function whatsappUrl(result, details, number = (globalThis.TariQBusiness?.current().whatsapp || '254792750254')) {
    const b = result.booking;
    const lines = ['Hello ' + (globalThis.TariQBusiness?.current().name || 'TariQ CarWash') + ', I have submitted booking request #' + result.bookingId + '. This is not yet confirmed.', '', 'Name: ' + details.name, 'Phone: ' + details.phone, 'Vehicle: ' + b.vehicle, 'Services: ' + [b.package ? b.package + ' package' : '', ...b.services].filter(Boolean).join(' + '), 'Estimated total: ' + money(b.estimatedTotal), 'Requested date: ' + b.date, 'Preferred time: ' + (b.time || 'Flexible')];
    if (details.notes) lines.push('Notes: ' + details.notes);
    return 'https://wa.me/' + number + '?text=' + encodeURIComponent(lines.join('\n'));
  }
  // randomUUID requires a secure context, whereas getRandomValues is also
  // available during HTTP testing on a trusted local network.
  /**
   * Generate a cryptographically random UUID v4 including a random-bytes fallback for local HTTP testing.
   * @param {Crypto} cryptoApi - Cryptographic random source.
   * @returns {string}
   * @throws {Error} Unavailable random source.
   */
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
