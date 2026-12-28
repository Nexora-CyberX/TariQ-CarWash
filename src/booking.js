/**
 * @file Authoritative vehicle/service/package catalog and booking validation. Stable IDs are persisted in the database.
 */
const VEHICLES = {
  saloon: 'Saloon / hatchback',
  suv: 'SUV / pickup',
  van: 'Van / matatu',
  motorcycle: 'Motorcycle / Sport Bike',
};

// Default KES rates and service eligibility; absent rates mean unsupported.
const SERVICES = {
  body: { name: 'Body Wash', prices: { saloon: 300, suv: 400, van: 500 } },
  engine: { name: 'Engine Wash', prices: { saloon: 500, suv: 600, van: 800 } },
  vacuum: { name: 'Vacuum Cleaning', prices: { saloon: 200, suv: 300, van: 400 } },
  polish: { name: 'Polishing & Buffing', prices: { saloon: 1500, suv: 2000, van: 2500 } },
  carpet: { name: 'Carpet Cleaning', prices: { saloon: 1000, suv: 1500, van: 2000 } },
  leather: { name: 'Leather Cleaning', prices: { saloon: 1500, suv: 2000, van: 2500 } },
  bike_body: { name: 'Motorcycle Body Wash', prices: { motorcycle: 250 } },
  bike_engine: { name: 'Engine Exterior Cleaning', prices: { motorcycle: 300 } },
  bike_rims: { name: 'Rim & Wheel Detailing', prices: { motorcycle: 150 } },
  bike_chain: { name: 'Chain Cleaning & Lubrication', prices: { motorcycle: 300 } },
  bike_polish: { name: 'Motorcycle Polishing & Buffing', prices: { motorcycle: 500 } },
  bike_seat: { name: 'Motorcycle Seat Cleaning', prices: { motorcycle: 150 } },
};

// Package membership and default discounts used to seed missing database rates.
const PACKAGES = {
  quick: { name: 'Quick Clean', includes: ['body', 'vacuum'], discount: 0.1 },
  full: { name: 'Full Clean', includes: ['body', 'vacuum', 'engine', 'carpet'], discount: 0.15 },
  showroom: {
    name: 'Showroom Finish',
    includes: ['body', 'vacuum', 'engine', 'carpet', 'polish', 'leather'],
    discount: 0.2,
  },
  // Whole-percent discounts and existing KES 50 rounding yield 350, 850 and 1350.
  bike_quick: { name: 'Quick Bike Wash', includes: ['bike_body', 'bike_rims'], discount: 0.12 },
  bike_full: { name: 'Full Bike Clean', includes: ['bike_body', 'bike_rims', 'bike_engine', 'bike_chain'], discount: 0.15 },
  bike_showroom: { name: 'Showroom Bike Finish', includes: ['bike_body', 'bike_rims', 'bike_engine', 'bike_chain', 'bike_polish', 'bike_seat'], discount: 0.18 },
};

/**
 * Format the reference instant as the Nairobi calendar date.
 * @param {Date} now - Reference instant.
 * @returns {string}
 */
function getBusinessDate(now) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  /**
   * Read one part of the formatted business calendar date.
   * @param {string} type - Formatted component name.
   * @returns {string}
   */
  const partValue = (type) => parts.find((part) => part.type === type).value;
  return partValue('year') + '-' + partValue('month') + '-' + partValue('day');
}

/**
 * Create a validation error with HTTP status 400.
 * @param {string} message - Customer-safe validation message.
 * @returns {Error}
 */
function invalid(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

/**
 * Normalize a Kenyan mobile number to international digits or return null.
 * @param {string} value - Kenyan mobile number supplied by the customer.
 * @returns {string|null}
 */
function normalizePhone(value) {
  const compact = value.trim().replace(/[\s()-]/g, '');
  if (/^0[17]\d{8}$/.test(compact)) return '254' + compact.slice(1);
  if (/^\+?254[17]\d{8}$/.test(compact)) return compact.replace(/^\+/, '');
  return null;
}

/**
 * Apply the package discount and round to the nearest KES 50 with a minimum of KES 50.
 * @param {Object} pkg - Package definition.
 * @param {string} vehicleId - Vehicle category identifier.
 * @param {Object} SERVICES - Service definitions indexed by identifier.
 * @returns {number}
 */
function packagePrice(pkg, vehicleId, SERVICES) {
  const fullPrice = pkg.includes.reduce(
    (sum, id) => sum + SERVICES[id].prices[vehicleId],
    0
  );
  return Math.max(1, Math.round((fullPrice * (1 - pkg.discount)) / 50)) * 50;
}

/**
 * Find an eligible package with exactly the selected service identifiers.
 * @param {string[]} serviceIds - Selected service identifiers.
 * @param {Object} PACKAGES - Compatible packages indexed by identifier.
 * @returns {Array|null}
 */
function findMatchingPackage(serviceIds, PACKAGES) {
  if (serviceIds.length === 0) return null;
  const selected = new Set(serviceIds);
  return Object.entries(PACKAGES).find(([, pkg]) =>
    pkg.includes.length === selected.size && pkg.includes.every((id) => selected.has(id))
  ) || null;
}

/**
 * Validate customer, vehicle, package, services, timing and consent; compute authoritative total including automatic exact package matching.
 * @param {Object|string} body - Request payload.
 * @param {Date} [now] - Reference instant; defaults to the current time.
 * @param {Object} [pricing] - Current server pricing catalog.
 * @returns {Object}
 * @throws {Error} HTTP 400 validation error for invalid input.
 */
function createBooking(body, now = new Date(), pricing = catalog) {
  const business = pricing.business || require('../public/js/business-profile').defaults;
  const SERVICES = Object.fromEntries(pricing.services.map(x => [x.id, x]));
  now = new Date(now);
  const today = getBusinessDate(now);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw invalid('Provide booking details.');
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2 || name.length > 100) {
    throw invalid('Enter a name between 2 and 100 characters.');
  }

  const phone = typeof body.phone === 'string' ? normalizePhone(body.phone) : null;
  if (!phone) throw invalid('Enter a valid Kenyan mobile phone number.');

  const vehicleId = body.vehicleId;
  if (typeof vehicleId !== 'string' || !Object.prototype.hasOwnProperty.call(VEHICLES, vehicleId) || !pricing.vehicles.some(v => v.id === vehicleId)) {
    throw invalid('Choose a valid vehicle type.');
  }
  // Only positive, explicitly configured rates can be booked for this vehicle.
  /**
   * Check that the chosen vehicle has a positive integer price for the service.
   * @param {string} id - Stable identifier or HTML element ID.
   * @returns {boolean}
   */
  const available = id => Object.hasOwn(SERVICES, id) && Number.isSafeInteger(SERVICES[id].prices[vehicleId]) && SERVICES[id].prices[vehicleId] > 0;
  const PACKAGES = Object.fromEntries(pricing.packages.filter(p => p.includes.every(available)).map(x => [x.id, x]));

  let packageId = body.packageId === undefined || body.packageId === null
    ? null
    : body.packageId;
  if (packageId !== null && (
    typeof packageId !== 'string' || !Object.prototype.hasOwnProperty.call(PACKAGES, packageId)
  )) {
    throw invalid('Choose a valid package for your vehicle.');
  }

  let serviceIds = body.serviceIds === undefined ? [] : body.serviceIds;
  if (!Array.isArray(serviceIds) || serviceIds.some((id) =>
    typeof id !== 'string' || !available(id)
  )) {
    throw invalid('Choose valid services for your vehicle.');
  }
  if (new Set(serviceIds).size !== serviceIds.length) {
    throw invalid('A service cannot be selected more than once.');
  }
  if (packageId && serviceIds.some((id) => PACKAGES[packageId].includes.includes(id))) {
    throw invalid('A service included in the package cannot also be added separately.');
  }
  const selectedServiceIds = [
    ...(packageId ? PACKAGES[packageId].includes : []),
    ...serviceIds,
  ];
  const matchingPackage = findMatchingPackage(selectedServiceIds, PACKAGES);
  if (matchingPackage) {
    packageId = matchingPackage[0];
    serviceIds = [];
  }
  if (!packageId && serviceIds.length === 0) {
    throw invalid('Choose at least one service or package.');
  }

  const date = body.date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw invalid('Choose a valid booking date.');
  }
  const parsedDate = new Date(date + 'T00:00:00.000Z');
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
    throw invalid('Choose a valid booking date.');
  }
  if (date < today) throw invalid('Choose today or a later date.');
  if (!business.days.includes(parsedDate.getUTCDay())) {
    throw invalid(new Date(date + 'T00:00:00Z').getUTCDay() === 0 ? 'Bookings are not available on Sundays.' : 'Bookings are not available on this closed day.');
  }

  const time = body.time === undefined || body.time === null || body.time === ''
    ? null
    : body.time;
  if (time !== null && (
    typeof time !== 'string' ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) || time < business.open || time > business.close
  )) {
    throw invalid('Choose a time between ' + business.open + ' and ' + business.close + '.');
  }

  const currentTime = now.toLocaleTimeString('en-GB', {
    timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit'
  });
  if (date === today && (time || business.close) < currentTime) {
    throw invalid('Choose a later time or another day in Kenya.');
  }

  if (body.notes !== undefined && typeof body.notes !== 'string') {
    throw invalid('Notes must be text.');
  }
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (notes.length > 500) throw invalid('Notes must be 500 characters or fewer.');

  const whatsappUpdatesOptIn = body.whatsappUpdatesOptIn === undefined
    ? false
    : body.whatsappUpdatesOptIn;
  if (typeof whatsappUpdatesOptIn !== 'boolean') {
    throw invalid('WhatsApp update permission must be true or false.');
  }

  const pkg = packageId ? PACKAGES[packageId] : null;
  const total = (pkg ? packagePrice(pkg, vehicleId, SERVICES) : 0) +
    serviceIds.reduce((sum, id) => sum + SERVICES[id].prices[vehicleId], 0);

  return {
    name,
    phone,
    vehicleId,
    vehicleLabel: VEHICLES[vehicleId],
    packageId,
    serviceIds,
    serviceLabels: serviceIds.map((id) => SERVICES[id].name),
    packageLabel: pkg ? pkg.name : null,
    total,
    date,
    time,
    notes,
    whatsappUpdatesOptIn,
  };
}

// Serialize stable IDs and default catalog definitions for rate seeding and API consumption.
const catalog = {
  vehicles: Object.entries(VEHICLES).map(([id, label]) => ({ id, label })),
  services: Object.entries(SERVICES).map(([id, service]) => ({ id, ...service })),
  packages: Object.entries(PACKAGES).map(([id, pkg]) => ({ id, ...pkg }))
};

module.exports = { createBooking, catalog };
