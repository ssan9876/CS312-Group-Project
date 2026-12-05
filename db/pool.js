const { Pool } = require('pg');

// Set DATABASE_SSL=true for hosted databases that require SSL.
const ssl = process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined;

module.exports = new Pool({ connectionString: process.env.DATABASE_URL, ssl });
