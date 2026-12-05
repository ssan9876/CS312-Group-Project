// `npm run db:setup`: runs schema.sql and seed.sql on DATABASE_URL.
// Does nothing if the tables already exist.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('./pool');

async function main() {
  const { rows } = await pool.query("SELECT to_regclass('public.users') AS existing");
  if (rows[0].existing) {
    console.log('The tables already exist; nothing to do.');
    return;
  }
  for (const file of ['schema.sql', 'seed.sql']) {
    await pool.query(fs.readFileSync(path.join(__dirname, file), 'utf8'));
    console.log(`Ran ${file}.`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
