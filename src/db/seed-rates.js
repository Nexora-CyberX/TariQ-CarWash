/**
 * @file Seed missing catalog rates without overwriting existing price settings.
 */
require('dotenv').config();
const pool = require('../config/database');
const loadRates = require('../rates');

// Seed only missing catalog rates, without schema changes or overwriting staff rates.
loadRates.seed()
  .then(() => loadRates())
  .then(catalog => console.log('Rate catalog ready: ' + catalog.vehicles.length + ' vehicle types, ' + catalog.services.length + ' services, ' + catalog.packages.length + ' packages.'))
  .catch(error => { console.error('Unable to seed rates:', error.code || error.message); process.exitCode = 1; })
  .finally(() => pool.end());
