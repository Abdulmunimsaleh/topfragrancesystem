'use strict';

const { initSchemaAndSeed, pool } = require('./db');

(async () => {
  try {
    console.log('Connecting to Neon PostgreSQL and initializing schema...');
    await initSchemaAndSeed();
    console.log('Database schema created and seeded successfully!');
    process.exit(0);
  } catch (err) {
    console.error('Database initialization failed:', err);
    process.exit(1);
  } finally {
    await pool.end().catch(() => {});
  }
})();
