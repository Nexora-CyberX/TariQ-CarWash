/** @file Validated singleton business settings; credentials never belong in this public profile. */
const pool = require('./config/database');
const { defaults } = require('../public/js/business-profile');
const fields = Object.keys(defaults);
/** @param {Object} input - Submitted profile. @returns {Object} Whitelisted validated profile. @throws {Error} Invalid settings. */
function validateProfile(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid business profile.');
    const p = Object.fromEntries(fields.map(k => [k, input[k]]));
    for (const [k, max] of Object.entries({ name: 70, email: 120, address: 200, logo: 200 })) {
        if (typeof p[k] !== 'string' || p[k].length > max) throw Error('Check ' + k + '.'); p[k] = p[k].trim();
    }
    if (p.name.length < 2 || !/^254[17]\d{8}$/.test(p.phone) || !/^254[17]\d{8}$/.test(p.whatsapp)) throw Error('Use a business name and Kenyan mobile numbers beginning 254.');
    if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) throw Error('Invalid email.');
    if (p.logo && !/^\/images\/[a-zA-Z0-9_./ -]+\.(?:png|webp|jpe?g)$/i.test(p.logo) || p.logo.includes('..')) throw Error('Logo must be a local PNG, WebP or JPEG under /images/.');
    if (![p.primaryColor, p.adminColor].every(c => typeof c === 'string' && /^#[a-f\d]{6}$/i.test(c))) throw Error('Invalid colors.');
    if (![p.open, p.close].every(t => typeof t === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)) || p.open >= p.close) throw Error('Choose valid opening and closing hours.');
    if (!Array.isArray(p.days) || !p.days.length || p.days.some(d => !Number.isInteger(d) || d < 0 || d > 6)) throw Error('Choose opening days.');
    p.days = [...new Set(p.days)].sort((a, b) => a - b);
    if (!Number.isInteger(p.depositPercent) || p.depositPercent < 1 || p.depositPercent > 99) throw Error('Deposit must be 1–99%.');
    return p;
}
/** @param {Object} [db] - Queryable PostgreSQL client/pool. @returns {Promise<Object>} Public business settings with revision. */
async function getProfile(db = pool) {
    const { rows: [row] } = await db.query('SELECT profile, revision FROM business_profile WHERE id=1');
    if (!row) throw Error('Run npm run migrate to initialize the business profile.');
    return { ...defaults, ...row.profile, revision: row.revision };
}
/** Save a profile with an optimistic revision guard; reject hours that conflict with existing active reservations. */
async function updateProfile(input, revision) {
    const p = validateProfile(input);
    if (!Number.isInteger(revision)) throw Error('Refresh settings before saving.');
    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        await db.query('LOCK TABLE booking_requests IN SHARE ROW EXCLUSIVE MODE');
        const conflicts = await db.query(`SELECT id FROM booking_requests WHERE status IN ('confirmed','in_progress')
            AND (starts < $1::time OR ends > $2::time OR NOT (extract(dow from requested_date)::integer = ANY($3::integer[]))) LIMIT 1`, [p.open, p.close, p.days]);
        if (conflicts.rowCount) { const e = Error('New hours conflict with an active reservation. Reschedule it before changing hours.'); e.status = 409; throw e; }
        const result = await db.query('UPDATE business_profile SET profile=$1::jsonb,revision=revision+1 WHERE id=1 AND revision=$2 RETURNING revision', [JSON.stringify(p), revision]);
        if (!result.rowCount) { const e = Error('Settings changed. Refresh first.'); e.status = 409; throw e; }
        await db.query('COMMIT'); return { ...p, revision: result.rows[0].revision };
    } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
}
module.exports = { validateProfile, getProfile, updateProfile };
