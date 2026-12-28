require('dotenv').config();
const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const derive = require('node:util').promisify(scrypt);
const pool = require('./config/database');

async function hash(password, salt = randomBytes(16).toString('hex')) {
  const bytes = await derive(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 });
  return salt + ':' + bytes.toString('hex');
}

async function authenticate(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string') return false;
  const { rows: [user] } = await pool.query('SELECT password_hash FROM staff WHERE username=$1', [username]);
  const candidate = await hash(password, user?.password_hash.split(':')[0]);
  return !!user && timingSafeEqual(Buffer.from(candidate), Buffer.from(user.password_hash));
}

async function add(username, password) {
  if (!/^[a-z0-9_-]{3,40}$/.test(username) || password.length < 16) throw Error('Invalid username or weak password');
  await pool.query('INSERT INTO staff(username,password_hash) VALUES($1,$2)', [username, await hash(password)]);
}
module.exports = { add, authenticate };

if (require.main === module) {
  const username = process.argv[2] || '';
  const password = randomBytes(24).toString('base64url');
  add(username, password).then(() => console.log('Save this new staff password privately:', password))
    .catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
}
