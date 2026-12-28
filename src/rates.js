/**
 * @file Merge live PostgreSQL rates with stable service definitions and seed missing entries.
 */
const { catalog } = require('./booking');
const pool = require('./config/database');

/**
 * Load current rates and construct the public vehicle, service and package catalog.
 * @returns {Promise<Object>}
 * @throws {Error} Missing rates or database failure.
 */
async function loadRates() {
  const { rows } = await pool.query('SELECT * FROM rates');
  const rates = Object.fromEntries(rows.map(r => [r.item + ':' + r.vehicle, r.amount]));
  /**
   * Retrieve the configured amount for an item and vehicle or discount marker.
   * @param {string} id - Stable identifier or HTML element ID.
   * @param {string} vehicle - Vehicle category identifier.
   * @returns {number}
   * @throws {Error} Missing rate; run migration or seed.
   */
  function get(id, vehicle) {
    const amount = rates[id + ':' + vehicle];
    if (!amount) throw Error('Missing rate. Run npm run migrate.');
    return amount;
  }
  const services = catalog.services.map(({ id, name, prices }) => ({
    id, name, prices: Object.fromEntries(Object.keys(prices).map(vehicle => [vehicle, get(id, vehicle)]))
  }));
  const packages = catalog.packages.map(pkg => ({ ...pkg, discount: get(pkg.id, 'discount') / 100 }));
  return { vehicles: catalog.vehicles, services, packages, business: await require('./business').getProfile() };
}
module.exports = loadRates;

/**
 * Insert only missing service and package rates without overwriting staff edits.
 * @returns {Promise<void>}
 * @throws {Error} Database failure.
 */
module.exports.seed = async function seed() {
  const entries = catalog.services.flatMap(service =>
    Object.entries(service.prices).map(([vehicle, amount]) => [service.id, vehicle, amount]));
  for (const pkg of catalog.packages) entries.push([pkg.id, 'discount', Math.round(pkg.discount * 100)]);
  await pool.query(
    'INSERT INTO rates SELECT * FROM unnest($1::text[], $2::text[], $3::integer[]) ON CONFLICT DO NOTHING',
    [0, 1, 2].map(index => entries.map(row => row[index])));
};
