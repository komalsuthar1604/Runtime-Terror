'use strict';

// Applies db/schema.sql to DATABASE_URL. Idempotent: safe to re-run.
// Usage: npm run db:init
const { loadConfig } = require('../src/config');
const { createPool, applySchema, TABLES } = require('../src/repo');

async function main() {
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error('DATABASE_URL is not set in the root .env');

  const pool = createPool(config.databaseUrl);
  try {
    await applySchema(pool);
    const { rows } = await pool.query(
      `SELECT relname, relrowsecurity FROM pg_class
        WHERE relkind = 'r' AND relname = ANY($1) ORDER BY relname`,
      [TABLES]
    );
    console.log('[db:init] schema applied. Tables (row level security on?):');
    for (const r of rows) console.log(`  - ${r.relname} (${r.relrowsecurity ? 'RLS on' : 'RLS OFF'})`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(`[db:init] failed: ${err.message}`);
  process.exit(1);
});
