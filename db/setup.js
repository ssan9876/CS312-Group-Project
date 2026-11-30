// Creates the tables (schema.sql) and loads the sample recipes (seed.sql) in the
// database named by DATABASE_URL. Run it once on a new database:
//   npm run db:setup
// It does nothing if the tables already exist, so it is safe to run again.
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
