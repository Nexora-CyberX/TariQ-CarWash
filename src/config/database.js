/**
 * @file PostgreSQL connection pool; DATABASE_URL is a server-side secret.
 */

const { Pool } = require('pg');

// Fail fast if a database connection string is not configured.
if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL must be set before the server starts.');
}

// Reuse the shared pool for parameterized database queries.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

/**
 * Report unexpected idle-client errors from the pool.
 * @param {Error} error - PostgreSQL connection error.
 * @returns {void}
 */
pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL connection error:', error.message);
});

module.exports = pool;
