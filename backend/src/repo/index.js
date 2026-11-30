'use strict';

const fs = require('fs');
const path = require('path');
const { createPool } = require('./pool');
const { createPgRepo, SIMILAR_NAME_THRESHOLD } = require('./pgRepo');

const SCHEMA_PATH = path.resolve(__dirname, '../../db/schema.sql');
const KYC_CASES_PATH = path.resolve(__dirname, '../../../data/samples/kyc-cases.json');

const TABLES = ['review_decisions', 'ai_results', 'uploaded_files', 'applications', 'accounts', 'customers'];

/** Create the repository for a database URL. Call repo.close() when done. */
function createRepo(databaseUrl) {
  const pool = createPool(databaseUrl);
  return createPgRepo(pool);
}

/** Apply db/schema.sql (idempotent). `db` is a pool or client. */
async function applySchema(db) {
  await db.query(fs.readFileSync(SCHEMA_PATH, 'utf8'));
}

/** Empty every table (tests only). */
async function truncateAll(db) {
  await db.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
}

/** existing_customers from data/samples/kyc-cases.json, in the shape seedCustomers expects. */
function loadExistingCustomers(file = KYC_CASES_PATH) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return (data.existing_customers || []).map((c) => ({
    customer_code: c.customer_id,
    name: c.name,
    dob: c.dob,
    pan: c.pan || null,
    address: c.address,
    accounts: c.accounts || [],
  }));
}

module.exports = {
  createRepo,
  createPool,
  createPgRepo,
  applySchema,
  truncateAll,
  loadExistingCustomers,
  SIMILAR_NAME_THRESHOLD,
  TABLES,
  SCHEMA_PATH,
};
