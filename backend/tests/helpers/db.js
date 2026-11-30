'use strict';

/**
 * Per-test-file database setup (TEST_DATABASE_URL only):
 *   apply the schema -> TRUNCATE all tables -> seed the existing customers.
 * Jest runs with --runInBand, so test files never share the database at the same time.
 */
const { getTestDatabaseUrl } = require('./dbGuard');
const { createPool, createPgRepo, applySchema, truncateAll, loadExistingCustomers } = require('../../src/repo');

async function setupTestDb() {
  const url = getTestDatabaseUrl();
  const pool = createPool(url);
  await applySchema(pool);
  await truncateAll(pool);
  const repo = createPgRepo(pool);
  await repo.seedCustomers(loadExistingCustomers());
  return { url, pool, repo, close: () => pool.end() };
}

module.exports = { setupTestDb };
