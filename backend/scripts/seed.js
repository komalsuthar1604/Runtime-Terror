'use strict';

// Loads existing_customers (and their accounts) from data/samples/kyc-cases.json into DATABASE_URL.
// Idempotent upsert: re-running does not duplicate customers or accounts.
// Usage: npm run seed   (run npm run db:init first)
const { loadConfig } = require('../src/config');
const { createRepo, loadExistingCustomers } = require('../src/repo');

async function main() {
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error('DATABASE_URL is not set in the root .env');

  const repo = createRepo(config.databaseUrl);
  try {
    const result = await repo.seedCustomers(loadExistingCustomers());
    console.log(`[seed] upserted ${result.customers} customers and ${result.accounts} accounts (synthetic data).`);
  } finally {
    await repo.close();
  }
}

main().catch((err) => {
  console.error(`[seed] failed: ${err.message}`);
  process.exit(1);
});
