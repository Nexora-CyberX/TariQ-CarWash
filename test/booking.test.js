/**
 * @file Server booking validation, price and package regression tests.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBooking } = require('../src/booking');

const validRequest = {
  name: 'Test Customer',
  phone: '0712 345 678',
  vehicleId: 'saloon',
  packageId: 'quick',
  serviceIds: ['engine'],
  date: '2027-01-04',
  time: '09:30',
  notes: '',
  total: 1,
};

/**
 * Regression scenario: normalizes contact details and calculates prices on the server.
 * @returns {void}
 */
test('normalizes contact details and calculates prices on the server', () => {
  const booking = createBooking(validRequest, '2027-01-01');

  assert.equal(booking.phone, '254712345678');
  assert.equal(booking.total, 950);
  assert.equal(booking.vehicleLabel, 'Saloon / hatchback');
  assert.deepEqual(booking.serviceLabels, ['Engine Wash']);
});

/**
 * Regression scenario: rejects Sundays and requests with unknown services.
 * @returns {void}
 */
test('rejects Sundays and requests with unknown services', () => {
  assert.throws(
    () => createBooking({ ...validRequest, date: '2027-01-03' }, '2027-01-01'),
    /Sundays/
  );
  assert.throws(
    () => createBooking({ ...validRequest, serviceIds: ['unknown'] }, '2027-01-01'),
    /valid services/
  );
});

/**
 * Regression scenario: rejects package services added again as extras.
 * @returns {void}
 */
test('rejects package services added again as extras', () => {
  assert.throws(
    () => createBooking({ ...validRequest, serviceIds: ['body'] }, '2027-01-01'),
    /included in the package/
  );
});

/**
 * Regression scenario: rejects malformed dates and times.
 * @returns {void}
 */
test('rejects malformed dates and times', () => {
  assert.throws(
    () => createBooking({ ...validRequest, date: '2027-02-30' }, '2027-01-01'),
    /valid booking date/
  );
  assert.throws(
    () => createBooking({ ...validRequest, time: '18:00' }, '2027-01-01'),
    /between 07:00 and 17:00/
  );
});

/**
 * Regression scenario: uses Nairobi time for same-day requests including closing time.
 * @returns {void}
 */
test('uses Nairobi time for same-day requests including closing time', () => {
  const now = '2027-01-04T07:00:00Z';
  assert.throws(() => createBooking(validRequest, now), /later time/);
  assert.equal(createBooking({ ...validRequest, time: '10:01' }, now).total, 950);
  assert.throws(() => createBooking({ ...validRequest, time: null }, '2027-01-04T14:01:00Z'), /later time/);
});

/**
 * Regression scenario: rejects invalid fields, duplicates, empty selections and past dates.
 * @returns {void}
 */
test('rejects invalid fields, duplicates, empty selections and past dates', () => {
  for (const patch of [{ phone: 'bad' }, { vehicleId: 'bus' }, { packageId: 'invalid' },
  { packageId: null, serviceIds: [] }, { serviceIds: ['engine', 'engine'] },
  { notes: 'a'.repeat(501) }, { date: '2026-12-12' }, { time: '06:59' },
  { whatsappUpdatesOptIn: 'yes' }]) {
    assert.throws(() => createBooking({ ...validRequest, ...patch }, '2027-01-01'), { status: 400 });
  }
});

/**
 * Regression scenario: stores explicit WhatsApp update consent and defaults old requests to no consent.
 * @returns {void}
 */
test('stores explicit WhatsApp update consent and defaults old requests to no consent', () => {
  assert.equal(createBooking(validRequest, '2027-01-01').whatsappUpdatesOptIn, false);
  assert.equal(createBooking({ ...validRequest, whatsappUpdatesOptIn: true }, '2027-01-01').whatsappUpdatesOptIn, true);
});
/**
 * Regression scenario: prices packages and extras across vehicles.
 * @returns {void}
 */
test('prices packages and extras across vehicles', () => {
  for (const [vehicleId, total] of [['saloon', 950], ['suv', 1250], ['van', 1600]]) {
    assert.equal(createBooking({ ...validRequest, vehicleId }, '2027-01-01').total, total);
  }
});

/**
 * Regression scenario: applies the matching package rate to individually selected services.
 * @returns {void}
 */
test('applies the matching package rate to individually selected services', () => {
  const { catalog } = require('../src/booking');
  for (const pkg of catalog.packages) {
    for (const { id: vehicleId } of catalog.vehicles.filter(v => pkg.includes.every(id => catalog.services.find(s => s.id === id).prices[v.id] > 0))) {
      const request = { ...validRequest, vehicleId };
      const individualBooking = createBooking({
        ...request,
        packageId: null,
        serviceIds: [...pkg.includes].reverse(),
      }, '2027-01-01');
      const packageBooking = createBooking({
        ...request,
        packageId: pkg.id,
        serviceIds: [],
      }, '2027-01-01');

      assert.equal(individualBooking.total, packageBooking.total);
      assert.equal(individualBooking.packageId, pkg.id);
      assert.equal(individualBooking.packageLabel, pkg.name);
      assert.deepEqual(individualBooking.serviceIds, []);
    }
  }
  assert.equal(createBooking({
    ...validRequest,
    packageId: null,
    serviceIds: catalog.packages.find((pkg) => pkg.id === 'full').includes,
  }, '2027-01-01').total, 1700);
});

/**
 * Regression scenario: upgrades a package and extras to a matching larger package rate.
 * @returns {void}
 */
test('upgrades a package and extras to a matching larger package rate', () => {
  const booking = createBooking({
    ...validRequest,
    packageId: 'quick',
    serviceIds: ['engine', 'carpet'],
  }, '2027-01-01');

  assert.equal(booking.total, 1700);
  assert.equal(booking.packageId, 'full');
  assert.deepEqual(booking.serviceIds, []);
});

/**
 * Regression scenario: motorcycle booking prices are authoritative and reject incompatible combinations.
 * @returns {void}
 */
test('motorcycle booking prices are authoritative and reject incompatible combinations', () => {
  const bike = { ...validRequest, vehicleId: 'motorcycle', packageId: 'bike_full', serviceIds: [] };
  const b = createBooking(bike, '2027-01-01');
  assert.equal(b.vehicleLabel, 'Motorcycle / Sport Bike');
  assert.equal(b.total, 850);
  assert.equal(createBooking({ ...bike, packageId: 'bike_quick', serviceIds: [] }, '2027-01-01').total, 350);
  assert.equal(createBooking({ ...bike, packageId: 'bike_showroom' }, '2027-01-01').total, 1350);
  assert.equal(createBooking({ ...bike, packageId: null, serviceIds: ['bike_rims', 'bike_seat'] }, '2027-01-01').total, 300);
  for (const patch of [{ packageId: 'quick' }, { serviceIds: ['vacuum'] }, { serviceIds: ['bike_chain'] }, { vehicleId: 'saloon' }]) assert.throws(() => createBooking({ ...bike, ...patch }, '2027-01-01'), { status: 400 });
  assert.throws(() => createBooking({ ...validRequest, packageId: null, serviceIds: ['bike_body'] }, '2027-01-01'), { status: 400 });
});
