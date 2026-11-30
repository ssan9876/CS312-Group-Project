const { Pool } = require('pg');

// Hosted databases (Render, Railway, Neon, ...) usually require SSL. Set
// DATABASE_SSL=true in that host's environment settings; leave it unset locally.
const ssl = process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined;

module.exports = new Pool({ connectionString: process.env.DATABASE_URL, ssl });
