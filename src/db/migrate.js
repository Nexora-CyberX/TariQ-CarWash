/**
 * @file Migration CLI: apply schema, seed missing rates and bootstrap an empty staff table.
 */
require('dotenv').config();
const pool = require('../config/database');
const sql = require('node:fs').readFileSync(require('node:path').join(__dirname, 'schema.sql'), 'utf8');
// Apply SQL first, seed missing rates, create an initial admin only for an empty staff table and close the pool.
pool.query(sql).then(async () => {
  await require('../rates').seed();
  if (process.env.ADMIN_PASSWORD && !(await pool.query('SELECT 1 FROM staff LIMIT 1')).rowCount) {
    await require('../accounts').add('admin', process.env.ADMIN_PASSWORD);
  }
}).then(() => console.log('Booking schema applied.'))
  .catch(error => { console.error(error.message); process.exitCode = 1; })
  .finally(() => pool.end());
